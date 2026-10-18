import { useState, useCallback } from 'react';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';

// ==========================================
// Linear Types
// ==========================================
export interface LinearIssue {
  id: string;
  title: string;
  state: {
    name: string;
    color: string;
  };
  assignee?: {
    name: string;
    avatarUrl?: string;
  };
  createdAt: string;
  url: string;
}

// ==========================================
// Jira Types
// ==========================================
export interface JiraIssue {
  id: string;
  key: string;
  fields: {
    summary: string;
    status: {
      name: string;
      statusCategory: {
        colorName: string;
      };
    };
    assignee?: {
      displayName: string;
      avatarUrls?: {
        '48x48': string;
      };
    };
    created: string;
  };
  url: string; // We'll compute this manually based on the domain
}

export function useTaskTrackerAPI() {
  const integrations = useIntegrationStore((s) => s.integrations);
  
  const linearConfig = integrations.find((i) => i.id === 'linear')?.config || {};
  const linearToken = linearConfig.token || '';

  const jiraConfig = integrations.find((i) => i.id === 'jira')?.config || {};
  const jiraEmail = jiraConfig.email || '';
  const jiraToken = jiraConfig.token || ''; // API Token
  const jiraDomain = jiraConfig.domain || ''; // e.g., "yourcompany.atlassian.net"

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [linearIssues, setLinearIssues] = useState<LinearIssue[]>([]);
  const [jiraIssues, setJiraIssues] = useState<JiraIssue[]>([]);

  // ── Linear API (GraphQL) ────────────────────────────────
  const fetchLinearIssues = useCallback(async () => {
    if (!linearToken) return;
    setLoading(true);
    setError(null);
    try {
      const query = `
        query {
          issues(first: 20, filter: { state: { type: { neq: "completed" } } }) {
            nodes {
              id
              title
              url
              createdAt
              state {
                name
                color
              }
              assignee {
                name
                avatarUrl
              }
            }
          }
        }
      `;
      const res = await fetchWithTimeout('https://api.linear.app/graphql', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': linearToken,
        },
        body: JSON.stringify({ query }),
      });
      if (!res.ok) {
        throw new Error(`Linear API Error: ${res.status}`);
      }
      const data = await res.json();
      if (data.errors) throw new Error(data.errors[0].message);
      
      setLinearIssues(data.data.issues.nodes);
    } catch (err: any) {
      setError(err.message || 'Ошибка загрузки Linear');
    } finally {
      setLoading(false);
    }
  }, [linearToken]);

  // ── Jira API (REST) ─────────────────────────────────────
  const fetchJiraIssues = useCallback(async () => {
    if (!jiraEmail || !jiraToken || !jiraDomain) return;
    setLoading(true);
    setError(null);
    try {
      const credentials = btoa(`${jiraEmail}:${jiraToken}`);
      // Searching for incomplete issues for current user (or globally if user prefers, currently just open issues)
      const res = await fetchWithTimeout(`https://${jiraDomain}/rest/api/3/search?jql=statusCategory != Done ORDER BY created DESC&maxResults=20`, {
        headers: {
          'Authorization': `Basic ${credentials}`,
          'Accept': 'application/json',
        },
      });
      if (!res.ok) {
        throw new Error(`Jira API Error: ${res.status}`);
      }
      const data = await res.json();
      
      // Inject URLs
      const issuesWithUrl = data.issues.map((i: any) => ({
        ...i,
        url: `https://${jiraDomain}/browse/${i.key}`,
      }));

      setJiraIssues(issuesWithUrl);
    } catch (err: any) {
      setError(err.message || 'Ошибка загрузки Jira');
    } finally {
      setLoading(false);
    }
  }, [jiraEmail, jiraToken, jiraDomain]);

  return {
    linearIssues,
    jiraIssues,
    fetchLinearIssues,
    fetchJiraIssues,
    loading,
    error,
    isLinearConnected: !!linearToken,
    isJiraConnected: !!(jiraEmail && jiraToken && jiraDomain),
  };
}
