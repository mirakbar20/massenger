// ============================================================
// useGitHubAPI — реальный GitHub REST API
// Токен хранится в useIntegrationStore (config.token)
// ============================================================

import { useState, useCallback } from 'react';
import { useIntegrationStore } from '@/store/useIntegrationStore';
import { fetchWithTimeout } from '@/lib/fetchWithTimeout';

export interface GitHubRepo {
  id: number;
  full_name: string;
  description: string;
  stargazers_count: number;
  open_issues_count: number;
  default_branch: string;
  html_url: string;
}

export interface GitHubPR {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed' | 'merged';
  user: { login: string; avatar_url: string };
  created_at: string;
  html_url: string;
  draft: boolean;
  mergeable_state?: string;
}

export interface GitHubCommit {
  sha: string;
  commit: {
    message: string;
    author: { name: string; date: string };
  };
  author: { login: string; avatar_url: string } | null;
  html_url: string;
}

export interface GitHubIssue {
  id: number;
  number: number;
  title: string;
  state: 'open' | 'closed';
  user: { login: string; avatar_url: string };
  labels: { name: string; color: string }[];
  created_at: string;
  html_url: string;
}

export interface GitHubUser {
  login: string;
  name: string;
  avatar_url: string;
  public_repos: number;
  followers: number;
}

interface GitHubState {
  repos: GitHubRepo[];
  prs: GitHubPR[];
  commits: GitHubCommit[];
  issues: GitHubIssue[];
  user: GitHubUser | null;
  loading: boolean;
  error: string | null;
}

export function useGitHubAPI() {
  const integrations = useIntegrationStore((s) => s.integrations);
  const githubConfig = integrations.find((i) => i.id === 'github')?.config || {};
  const token = githubConfig.token || '';
  const repoFullName = githubConfig.repo || ''; // e.g. "owner/repo"

  const [state, setState] = useState<GitHubState>({
    repos: [],
    prs: [],
    commits: [],
    issues: [],
    user: null,
    loading: false,
    error: null,
  });

  const headers: Record<string, string> = {
    'Accept': 'application/vnd.github.v3+json',
    ...(token ? { 'Authorization': `Bearer ${token}` } : {}),
  };

  const request = useCallback(async (endpoint: string) => {
    const res = await fetchWithTimeout(`https://api.github.com${endpoint}`, { headers });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.message || `GitHub API error: ${res.status}`);
    }
    return res.json();
  }, [token]);

  // ── Загрузить профиль пользователя ──────────────────────
  const fetchUser = useCallback(async () => {
    if (!token) return;
    setState((p) => ({ ...p, loading: true, error: null }));
    try {
      const data = await request('/user');
      setState((p) => ({ ...p, user: data, loading: false }));
    } catch (e: any) {
      setState((p) => ({ ...p, error: e.message, loading: false }));
    }
  }, [request, token]);

  // ── Загрузить репозитории ────────────────────────────────
  const fetchRepos = useCallback(async () => {
    if (!token) return;
    setState((p) => ({ ...p, loading: true, error: null }));
    try {
      const data = await request('/user/repos?sort=updated&per_page=10&type=owner');
      setState((p) => ({ ...p, repos: data, loading: false }));
    } catch (e: any) {
      setState((p) => ({ ...p, error: e.message, loading: false }));
    }
  }, [request, token]);

  // ── Загрузить Pull Requests репозитория ─────────────────
  const fetchPRs = useCallback(async (repo?: string) => {
    const target = repo || repoFullName;
    if (!target) {
      setState((p) => ({ ...p, error: 'Укажите репозиторий в настройках GitHub' }));
      return;
    }
    setState((p) => ({ ...p, loading: true, error: null }));
    try {
      const data = await request(`/repos/${target}/pulls?state=all&per_page=15&sort=updated`);
      setState((p) => ({ ...p, prs: data, loading: false }));
    } catch (e: any) {
      setState((p) => ({ ...p, error: e.message, loading: false }));
    }
  }, [request, repoFullName]);

  // ── Загрузить коммиты ────────────────────────────────────
  const fetchCommits = useCallback(async (repo?: string) => {
    const target = repo || repoFullName;
    if (!target) return;
    setState((p) => ({ ...p, loading: true, error: null }));
    try {
      const data = await request(`/repos/${target}/commits?per_page=15`);
      setState((p) => ({ ...p, commits: data, loading: false }));
    } catch (e: any) {
      setState((p) => ({ ...p, error: e.message, loading: false }));
    }
  }, [request, repoFullName]);

  // ── Загрузить Issues ─────────────────────────────────────
  const fetchIssues = useCallback(async (repo?: string) => {
    const target = repo || repoFullName;
    if (!target) return;
    setState((p) => ({ ...p, loading: true, error: null }));
    try {
      const data = await request(`/repos/${target}/issues?state=open&per_page=15`);
      // Фильтруем PR из issues (GitHub возвращает их вместе)
      const issues = data.filter((i: any) => !i.pull_request);
      setState((p) => ({ ...p, issues, loading: false }));
    } catch (e: any) {
      setState((p) => ({ ...p, error: e.message, loading: false }));
    }
  }, [request, repoFullName]);

  // ── Загрузить всё сразу ──────────────────────────────────
  const fetchAll = useCallback(async () => {
    if (!token) {
      setState((p) => ({ ...p, error: 'Добавьте GitHub Token в настройках интеграции' }));
      return;
    }
    setState((p) => ({ ...p, loading: true, error: null }));
    try {
      const [user, repos] = await Promise.all([
        request('/user'),
        request('/user/repos?sort=updated&per_page=8&type=owner'),
      ]);
      setState((p) => ({ ...p, user, repos, loading: false }));

      // Если репо уже указан — грузим PR, коммиты, issues
      if (repoFullName) {
        const [prs, commits, issuesRaw] = await Promise.all([
          request(`/repos/${repoFullName}/pulls?state=open&per_page=10`),
          request(`/repos/${repoFullName}/commits?per_page=10`),
          request(`/repos/${repoFullName}/issues?state=open&per_page=10`),
        ]);
        setState((p) => ({
          ...p,
          prs,
          commits,
          issues: issuesRaw.filter((i: any) => !i.pull_request),
        }));
      }
    } catch (e: any) {
      setState((p) => ({ ...p, error: e.message, loading: false }));
    }
  }, [request, token, repoFullName]);

  const isConnected = !!token;

  return {
    ...state,
    isConnected,
    token,
    repoFullName,
    fetchUser,
    fetchRepos,
    fetchPRs,
    fetchCommits,
    fetchIssues,
    fetchAll,
  };
}
