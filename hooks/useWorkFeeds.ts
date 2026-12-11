import { useCallback, useMemo, useState } from 'react';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';

export type WorkFeedKind = 'Jira' | 'Linear';

export interface WorkFeedRow {
  id: string;
  kind: WorkFeedKind;
  title: string;
  state: string;
  updatedAt: string;
  url: string;
}

export interface WorkFeedErrors {
  jira?: string;
  linear?: string;
}

type WorkFeedProvider = 'jira' | 'linear';

type ProviderResult =
  | { provider: WorkFeedProvider; rows: WorkFeedRow[] }
  | { provider: WorkFeedProvider; error: string };

const LINEAR_QUERY =
  'query { viewer { assignedIssues(first: 10, orderBy: updatedAt) { nodes { id identifier title state { name } updatedAt url } } } }';

const shorten = (message: unknown, fallback: string): string => {
  const text = message instanceof Error ? message.message : '';
  return (text || fallback).slice(0, 140);
};

/** Jira config may contain a full URL; the REST call needs only the host. */
export const normalizeJiraDomain = (value: string): string =>
  value
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '');

async function fetchLinearRows(token: string): Promise<WorkFeedRow[]> {
  const response = await fetchWithTimeout('https://api.linear.app/graphql', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: token,
    },
    body: JSON.stringify({ query: LINEAR_QUERY }),
  });
  if (!response.ok) {
    throw new Error(`Linear: HTTP ${response.status}`);
  }
  const payload = await response.json();
  if (Array.isArray(payload?.errors) && payload.errors.length > 0) {
    throw new Error(`Linear: ${payload.errors[0]?.message || 'ошибка GraphQL'}`);
  }
  const nodes = payload?.data?.viewer?.assignedIssues?.nodes;
  if (!Array.isArray(nodes)) return [];
  return nodes.map((node: any): WorkFeedRow => ({
    id: `linear-${node.id}`,
    kind: 'Linear',
    title: [node.identifier, node.title].filter(Boolean).join(' '),
    state: node.state?.name || '',
    updatedAt: node.updatedAt || '',
    url: node.url || '',
  }));
}

async function fetchJiraRows(domain: string, email: string, token: string): Promise<WorkFeedRow[]> {
  if (typeof btoa !== 'function') {
    throw new Error('Jira: base64-кодировщик недоступен');
  }
  const credentials = btoa(`${email}:${token}`);
  const url = `https://${domain}/rest/api/3/search?jql=assignee%3DcurrentUser()%20ORDER%20BY%20updated%20DESC&maxResults=10&fields=summary,status,updated`;
  const response = await fetchWithTimeout(url, {
    headers: {
      Authorization: `Basic ${credentials}`,
      Accept: 'application/json',
    },
  });
  if (!response.ok) {
    throw new Error(`Jira: HTTP ${response.status}`);
  }
  const payload = await response.json();
  const issues = Array.isArray(payload?.issues) ? payload.issues : [];
  return issues.map((issue: any): WorkFeedRow => ({
    id: `jira-${issue.id || issue.key}`,
    kind: 'Jira',
    title: [issue.key, issue.fields?.summary].filter(Boolean).join(' '),
    state: issue.fields?.status?.name || '',
    updatedAt: issue.fields?.updated || '',
    url: issue.key ? `https://${domain}/browse/${issue.key}` : '',
  }));
}

async function settle(
  provider: WorkFeedProvider,
  run: () => Promise<WorkFeedRow[]>,
): Promise<ProviderResult> {
  try {
    return { provider, rows: await run() };
  } catch (error) {
    return {
      provider,
      error: shorten(error, provider === 'jira' ? 'Jira недоступна' : 'Linear недоступен'),
    };
  }
}

/**
 * Jira/Linear assigned issues for the Team Hub Feeds tab.
 * Providers with incomplete credentials are skipped silently; a failure in one
 * provider never rejects the combined refresh.
 */
export function useWorkFeeds() {
  const integrations = useIntegrationStore((state) => state.integrations);
  const jiraConfig = integrations.find((item) => item.id === 'jira')?.config;
  const linearConfig = integrations.find((item) => item.id === 'linear')?.config;

  const jiraDomain = normalizeJiraDomain(jiraConfig?.domain || '');
  const jiraEmail = (jiraConfig?.email || '').trim();
  const jiraToken = (jiraConfig?.token || '').trim();
  const linearToken = (linearConfig?.token || '').trim();

  const jiraReady = Boolean(jiraDomain && jiraEmail && jiraToken);
  const linearReady = Boolean(linearToken);

  const [rows, setRows] = useState<WorkFeedRow[]>([]);
  const [errors, setErrors] = useState<WorkFeedErrors>({});
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    if (!jiraReady && !linearReady) {
      setRows([]);
      setErrors({});
      setLoading(false);
      return;
    }

    setLoading(true);
    setErrors({});

    const requests: Promise<ProviderResult>[] = [];
    if (jiraReady) {
      requests.push(settle('jira', () => fetchJiraRows(jiraDomain, jiraEmail, jiraToken)));
    }
    if (linearReady) {
      requests.push(settle('linear', () => fetchLinearRows(linearToken)));
    }

    const results = await Promise.all(requests);
    const nextRows: WorkFeedRow[] = [];
    const nextErrors: WorkFeedErrors = {};
    for (const result of results) {
      if ('error' in result) {
        nextErrors[result.provider] = result.error;
      } else {
        nextRows.push(...result.rows);
      }
    }
    nextRows.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    setRows(nextRows);
    setErrors(nextErrors);
    setLoading(false);
  }, [jiraReady, linearReady, jiraDomain, jiraEmail, jiraToken, linearToken]);

  const jiraRows = useMemo(() => rows.filter((row) => row.kind === 'Jira'), [rows]);
  const linearRows = useMemo(() => rows.filter((row) => row.kind === 'Linear'), [rows]);

  return {
    rows,
    jiraRows,
    linearRows,
    errors,
    loading,
    refresh,
    jiraReady,
    linearReady,
  };
}
