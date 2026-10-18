import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuthStore } from '@/store/useAuthStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import {
  ExecutionLog,
  Workflow,
  WorkflowNode,
  useWorkflowStore,
} from '@/store/useWorkflowStore';

type WorkflowRow = {
  id: string;
  project_id: string;
  name: string;
  trigger: string;
  action: string;
  enabled: boolean;
  created_at: string | null;
  nodes: unknown;
};

type RunRow = {
  id: string;
  workflow_id: string;
  status: 'running' | 'success' | 'failed';
  details: string | null;
  created_at: string | null;
};

export type WorkflowActionResult = {
  ok: boolean;
  error?: string;
  details?: string;
};

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error ? error.message : (typeof error === 'object' && error && 'message' in error && typeof error.message === 'string'
    ? error.message
    : fallback);

const formatDate = (value: string | null | undefined, withTime = false) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ru-RU', withTime
    ? { dateStyle: 'short', timeStyle: 'short' }
    : { dateStyle: 'short' });
};

const iconForNode = (name: string, type: 'trigger' | 'action') => {
  const value = name.toLowerCase();
  if (value.includes('github') || value.includes('pr')) return 'logo-github';
  if (value.includes('jira')) return 'clipboard-outline';
  if (value.includes('figma')) return 'color-palette-outline';
  if (value.includes('payment') || value.includes('платеж')) return 'card-outline';
  if (value.includes('message') || value.includes('сообщ')) return 'chatbubble-ellipses-outline';
  if (value.includes('task') || value.includes('задач')) return 'checkbox-outline';
  if (value.includes('summary') || value.includes('summarize') || value.includes('свод')) return 'sparkles-outline';
  if (value.includes('notify') || value.includes('уведом')) return 'notifications-outline';
  if (value.includes('kyc')) return 'shield-checkmark-outline';
  return type === 'trigger' ? 'flash-outline' : 'play-outline';
};

const normalizeNodes = (row: WorkflowRow): WorkflowNode[] => {
  if (Array.isArray(row.nodes)) {
    return row.nodes
      .filter((node): node is Record<string, unknown> => !!node && typeof node === 'object')
      .map((node, index) => ({
        id: typeof node.id === 'string' ? node.id : `${row.id}-node-${index}`,
        type: node.type === 'trigger' ? 'trigger' : 'action',
        name: typeof node.name === 'string' ? node.name : 'Шаг процесса',
        config: node.config && typeof node.config === 'object'
          ? node.config as Record<string, unknown>
          : { icon: iconForNode(typeof node.name === 'string' ? node.name : '', node.type === 'trigger' ? 'trigger' : 'action') },
      }));
  }

  // Read legacy rows created before the nodes JSON column existed. They can
  // be displayed, but the server migration is still required for execution.
  const legacyActions = row.action
    .split(/\s*(?:→|->|,)\s*/)
    .map((value) => value.trim())
    .filter(Boolean);
  return [
    {
      id: `${row.id}-trigger`,
      type: 'trigger',
      name: row.trigger,
      config: { icon: iconForNode(row.trigger, 'trigger'), legacy: true },
    },
    ...legacyActions.map((name, index) => ({
      id: `${row.id}-action-${index}`,
      type: 'action' as const,
      name,
      config: { icon: iconForNode(name, 'action'), legacy: true },
    })),
  ];
};

const toWorkflow = (row: WorkflowRow): Workflow => ({
  id: row.id,
  name: row.name,
  nodes: normalizeNodes(row),
  enabled: row.enabled !== false,
  createdAt: formatDate(row.created_at),
});

const toLog = (run: RunRow, workflowNames: Record<string, string>): ExecutionLog => ({
  id: run.id,
  workflowId: run.workflow_id,
  workflowName: workflowNames[run.workflow_id] || 'Рабочий процесс',
  timestamp: formatDate(run.created_at, true),
  status: run.status === 'success' ? 'success' : 'failed',
  details: run.status === 'running' ? 'Запуск выполняется…' : (run.details || 'Нет подробностей'),
});

export function useSupabaseWorkflows() {
  const user = useAuthStore((state) => state.user);
  const activeRoomId = useWorkspaceStore((state) => state.activeRoomId);
  const [isLoading, setIsLoading] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const requestIdRef = useRef(0);

  const loadWorkflows = useCallback(async (projectId: string | null = activeRoomId) => {
    const requestId = ++requestIdRef.current;
    if (!user || !projectId) {
      useWorkflowStore.setState({ workflows: [], logs: [] });
      setBackendError(null);
      return;
    }

    setIsLoading(true);
    setBackendError(null);
    try {
      const { data, error } = await supabase
        .from('workflows')
        .select('id, project_id, name, trigger, action, enabled, created_at, nodes')
        .eq('project_id', projectId)
        .order('created_at', { ascending: false });
      if (error) throw error;

      const rows = (data || []) as WorkflowRow[];
      const workflows = rows.map(toWorkflow);
      const names = Object.fromEntries(workflows.map((workflow) => [workflow.id, workflow.name]));
      let logs: ExecutionLog[] = [];

      if (workflows.length > 0) {
        const { data: runRows, error: runsError } = await supabase
          .from('workflow_runs')
          .select('id, workflow_id, status, details, created_at')
          .in('workflow_id', workflows.map((workflow) => workflow.id))
          .order('created_at', { ascending: false })
          .limit(100);
        if (runsError) throw runsError;
        logs = ((runRows || []) as RunRow[]).map((run) => toLog(run, names));
      }

      if (requestId === requestIdRef.current) {
        useWorkflowStore.setState({ workflows, logs });
      }
    } catch (error: any) {
      if (requestId === requestIdRef.current) {
        useWorkflowStore.setState({ workflows: [], logs: [] });
        const message = error?.message || 'Не удалось загрузить рабочие процессы.';
        setBackendError(message.includes('nodes') || message.includes('workflow_runs')
          ? 'Примените миграцию workflow backend в Supabase.'
          : message);
      }
    } finally {
      if (requestId === requestIdRef.current) setIsLoading(false);
    }
  }, [activeRoomId, user]);

  useEffect(() => {
    loadWorkflows(activeRoomId);
  }, [activeRoomId, loadWorkflows]);

  const createWorkflow = useCallback(async (
    name: string,
    nodes: WorkflowNode[],
    projectId: string | null = activeRoomId,
  ): Promise<WorkflowActionResult> => {
    if (!user) return { ok: false, error: 'Войдите в аккаунт.' };
    if (!projectId) return { ok: false, error: 'Сначала выберите проект.' };
    if (!name.trim()) return { ok: false, error: 'Введите название процесса.' };
    if (nodes.length < 2 || nodes[0]?.type !== 'trigger' || !nodes.slice(1).some((node) => node.type === 'action')) {
      return { ok: false, error: 'Добавьте триггер и хотя бы одно действие.' };
    }

    const trigger = nodes[0];
    const action = nodes.filter((node) => node.type === 'action').map((node) => node.name).join(' → ');
    try {
      const { data, error } = await supabase
        .from('workflows')
        .insert({
          project_id: projectId,
          name: name.trim(),
          trigger: trigger.name,
          action,
          nodes,
          enabled: true,
          created_by: user.id,
          updated_at: new Date().toISOString(),
        })
        .select('id, project_id, name, trigger, action, enabled, created_at, nodes')
        .single();
      if (error || !data) {
        const message = error?.message || 'Не удалось сохранить процесс.';
        setBackendError(message.includes('nodes') ? 'Примените миграцию workflow backend в Supabase.' : message);
        return { ok: false, error: message };
      }

      useWorkflowStore.setState((state) => ({
        workflows: [toWorkflow(data as WorkflowRow), ...state.workflows],
      }));
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorMessage(error, 'Не удалось сохранить процесс.') };
    }
  }, [activeRoomId, user]);

  const toggleWorkflow = useCallback(async (id: string): Promise<WorkflowActionResult> => {
    const current = useWorkflowStore.getState().workflows.find((workflow) => workflow.id === id);
    if (!current) return { ok: false, error: 'Процесс не найден.' };
    const enabled = !current.enabled;
    useWorkflowStore.setState((state) => ({
      workflows: state.workflows.map((workflow) => workflow.id === id ? { ...workflow, enabled } : workflow),
    }));

    try {
      const { error } = await supabase
        .from('workflows')
        .update({ enabled, updated_at: new Date().toISOString() })
        .eq('id', id);
      if (error) throw error;
    } catch (error) {
      useWorkflowStore.setState((state) => ({
        workflows: state.workflows.map((workflow) => workflow.id === id ? { ...workflow, enabled: current.enabled } : workflow),
      }));
      return { ok: false, error: errorMessage(error, 'Не удалось изменить процесс.') };
    }
    return { ok: true };
  }, []);

  const deleteWorkflow = useCallback(async (id: string): Promise<WorkflowActionResult> => {
    const previous = useWorkflowStore.getState();
    try {
      const { error } = await supabase.from('workflows').delete().eq('id', id);
      if (error) throw error;
      useWorkflowStore.setState({
        workflows: previous.workflows.filter((workflow) => workflow.id !== id),
        logs: previous.logs.filter((log) => log.workflowId !== id),
      });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorMessage(error, 'Не удалось удалить процесс.') };
    }
  }, []);

  const runWorkflow = useCallback(async (id: string): Promise<WorkflowActionResult> => {
    try {
      const { data, error } = await supabase.functions.invoke('run-workflow', {
        body: { workflowId: id },
      });
      await loadWorkflows(activeRoomId);
      if (error) {
        const serverDetails = data?.runs?.[0]?.details || data?.error;
        return { ok: false, error: serverDetails || error.message || 'Запуск не выполнен.' };
      }
      const details = data?.runs?.[0]?.details || (data?.ok ? 'Процесс выполнен.' : undefined);
      return { ok: data?.ok === true, details, error: data?.ok === true ? undefined : details || 'Процесс завершился с ошибкой.' };
    } catch (error) {
      return { ok: false, error: errorMessage(error, 'Запуск не выполнен.') };
    }
  }, [activeRoomId, loadWorkflows]);

  const clearLogs = useCallback(async (): Promise<WorkflowActionResult> => {
    const workflowIds = useWorkflowStore.getState().workflows.map((workflow) => workflow.id);
    if (!workflowIds.length) return { ok: true };
    try {
      const { error } = await supabase.from('workflow_runs').delete().in('workflow_id', workflowIds);
      if (error) throw error;
      useWorkflowStore.setState({ logs: [] });
      return { ok: true };
    } catch (error) {
      return { ok: false, error: errorMessage(error, 'Не удалось очистить журнал.') };
    }
  }, []);

  return {
    backendError,
    isLoading,
    loadWorkflows,
    createWorkflow,
    toggleWorkflow,
    deleteWorkflow,
    runWorkflow,
    clearLogs,
  };
}
