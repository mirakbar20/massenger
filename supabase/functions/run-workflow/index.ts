import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

type WorkflowNode = {
  id?: string;
  type?: 'trigger' | 'action' | string;
  name?: string;
  config?: Record<string, unknown>;
};

type WorkflowEvent = {
  type?: string;
  id?: string;
  text?: string;
  [key: string]: unknown;
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const nodeName = (node: WorkflowNode) => (node.name || '').trim().toLowerCase();

const eventMatchesTrigger = (trigger: WorkflowNode, event: WorkflowEvent) => {
  const name = nodeName(trigger);
  const type = (event.type || '').toLowerCase();
  if (!type) return true;
  if (name.includes('github') || name.includes('pull request') || name.includes('pr')) {
    return type === 'github_pr' || type === 'github';
  }
  if (name.includes('jira')) return type === 'jira_issue' || type === 'jira';
  if (name.includes('figma')) return type === 'figma_comment' || type === 'figma';
  if (name.includes('payment') || name.includes('платеж')) return type === 'payment';
  if (name.includes('message') || name.includes('keyword') || name.includes('сообщ')) {
    if (type !== 'message') return false;
    const keyword = typeof trigger.config?.keyword === 'string'
      ? trigger.config.keyword.trim().toLowerCase()
      : '';
    const text = typeof event.text === 'string' ? event.text.toLowerCase() : '';
    return !keyword || text.includes(keyword);
  }
  return false;
};

const safeText = (value: unknown, fallback: string, max = 500) => {
  const text = typeof value === 'string' ? value.trim() : '';
  return (text || fallback).slice(0, max);
};

const runWithTimeout = async (url: string, init: RequestInit, ms: number) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const authorization = req.headers.get('Authorization');
    if (!supabaseUrl || !anonKey || !serviceRoleKey || !authorization) {
      return json({ error: 'Unauthorized' }, 401);
    }

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: 'Unauthorized' }, 401);

    const admin = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json().catch(() => ({}));
    const requestedWorkflowId = body?.workflowId;
    const requestedProjectId = body?.projectId;
    const event = (body?.event && typeof body.event === 'object' ? body.event : {}) as WorkflowEvent;

    if (requestedWorkflowId !== undefined && !isUuid(requestedWorkflowId)) {
      return json({ error: 'workflowId must be a UUID' }, 400);
    }
    if (requestedProjectId !== undefined && !isUuid(requestedProjectId)) {
      return json({ error: 'projectId must be a UUID' }, 400);
    }
    if (!requestedWorkflowId && !requestedProjectId) {
      return json({ error: 'workflowId or projectId is required' }, 400);
    }

    let workflowQuery = admin
      .from('workflows')
      .select('id, project_id, name, nodes, enabled')
      .eq('enabled', true);
    if (requestedWorkflowId) workflowQuery = workflowQuery.eq('id', requestedWorkflowId);
    if (requestedProjectId) workflowQuery = workflowQuery.eq('project_id', requestedProjectId);
    const { data: workflows, error: workflowError } = await workflowQuery;
    if (workflowError) {
      console.error('[run-workflow] workflow query failed:', workflowError.message);
      return json({ error: 'Workflow backend is not configured. Apply the workflow migration.' }, 503);
    }
    if (!workflows?.length) return json({ error: 'Workflow not found or disabled' }, 404);

    const projectIds = [...new Set(workflows.map((workflow) => workflow.project_id).filter(isUuid))];
    const { data: projects, error: projectError } = await admin
      .from('projects')
      .select('id, title, owner_id')
      .in('id', projectIds);
    if (projectError) throw projectError;

    const { data: memberships, error: membershipError } = await admin
      .from('project_members')
      .select('project_id, user_id')
      .in('project_id', projectIds)
      .eq('user_id', user.id);
    if (membershipError) throw membershipError;

    const allowedProjects = new Set(
      (projects || [])
        .filter((project) => project.owner_id === user.id || (memberships || []).some((m) => m.project_id === project.id))
        .map((project) => project.id),
    );
    const allowedWorkflows = workflows.filter((workflow) => allowedProjects.has(workflow.project_id));
    if (!allowedWorkflows.length) return json({ error: 'You are not a member of this project' }, 403);

    const hasEvent = Object.keys(event).length > 0;
    const selected = hasEvent
      ? allowedWorkflows.filter((workflow) => {
        const nodes = Array.isArray(workflow.nodes) ? workflow.nodes as WorkflowNode[] : [];
        return nodes[0]?.type === 'trigger' && eventMatchesTrigger(nodes[0], event);
      })
      : allowedWorkflows;
    if (!selected.length) return json({ ok: true, matched: 0, runs: [] });

    const results: Array<Record<string, unknown>> = [];
    for (const workflow of selected) {
      const nodes = Array.isArray(workflow.nodes) ? workflow.nodes as WorkflowNode[] : [];
      const actions = nodes.filter((node) => node.type === 'action');
      const eventKey = typeof event.id === 'string' && event.id.trim() ? event.id.trim().slice(0, 200) : null;

      if (eventKey) {
        const { data: existing } = await admin
          .from('workflow_runs')
          .select('id, status, details')
          .eq('workflow_id', workflow.id)
          .eq('event_key', eventKey)
          .maybeSingle();
        if (existing) {
          results.push({ workflowId: workflow.id, runId: existing.id, status: existing.status, details: existing.details, duplicate: true });
          continue;
        }
      }

      const unsupported = actions
        .filter((action) => !['send message', 'message', 'create task', 'task', 'summarize', 'summary', 'notify', 'уведом', 'kyc'].some((part) => nodeName(action).includes(part)))
        .map((action) => action.name || 'Unknown action');
      const hasKyc = actions.some((action) => nodeName(action).includes('kyc'));
      const project = (projects || []).find((candidate) => candidate.id === workflow.project_id);
      const preflightError = !nodes.length || nodes[0]?.type !== 'trigger'
        ? 'Workflow must start with a trigger.'
        : !actions.length
          ? 'Workflow must contain at least one action.'
          : unsupported.length
            ? `Unsupported action: ${unsupported.join(', ')}`
            : hasKyc
              ? 'KYC provider is not configured on the server.'
              : null;

      let runId: string | null = null;
      try {
        const { data: run, error: runError } = await admin
          .from('workflow_runs')
          .insert({ workflow_id: workflow.id, triggered_by: user.id, event_key: eventKey, status: 'running' })
          .select('id')
          .single();
        if (runError) {
          if (runError.code === '23505' && eventKey) {
            const { data: existing } = await admin
              .from('workflow_runs')
              .select('id, status, details')
              .eq('workflow_id', workflow.id)
              .eq('event_key', eventKey)
              .maybeSingle();
            results.push({ workflowId: workflow.id, runId: existing?.id, status: existing?.status || 'success', details: existing?.details || 'Duplicate event ignored.', duplicate: true });
            continue;
          }
          throw runError;
        }
        runId = run.id;

        if (preflightError) throw new Error(preflightError);

        const details: string[] = [];
        for (const action of actions) {
          const name = nodeName(action);
          if (name.includes('create task') || name === 'task' || name.includes('задач')) {
            const sourceText = safeText(event.text, 'Workflow trigger');
            const configuredLabel = action.config?.taskLabel;
            const label = safeText(configuredLabel, `[${workflow.name}] ${sourceText}`, 180);
            const { error } = await admin.from('tasks').insert({
              project_id: workflow.project_id,
              label,
              color: typeof action.config?.color === 'string' ? action.config.color : '#A78BFA',
              status: 'Kanban',
              created_by: user.id,
            });
            if (error) throw error;
            details.push(`Task created: ${label}`);
            continue;
          }

          if (name.includes('send message') || name.includes('message') || name.includes('сообщ')) {
            const message = safeText(action.config?.message, safeText(event.text, `Workflow «${workflow.name}» completed.`), 1000);
            const { error } = await admin.from('feed_items').insert({
              project_id: workflow.project_id,
              author_id: user.id,
              kind: 'text',
              title: workflow.name,
              body: message,
              metadata: { source: 'workflow', workflow_id: workflow.id, event_type: event.type || 'manual' },
            });
            if (error) throw error;
            details.push('Project message added.');
            continue;
          }

          if (name.includes('summarize') || name.includes('summary') || name.includes('свод')) {
            const googleApiKey = Deno.env.get('GOOGLE_API_KEY') || Deno.env.get('GEMINI_API_KEY');
            if (!googleApiKey) throw new Error('AI provider is not configured on the server.');
            const { data: feed, error: feedError } = await admin
              .from('feed_items')
              .select('title, body, created_at')
              .eq('project_id', workflow.project_id)
              .order('created_at', { ascending: false })
              .limit(20);
            if (feedError) throw feedError;
            const source = (feed || [])
              .map((item) => [item.title, item.body].filter(Boolean).join(': '))
              .filter(Boolean)
              .join('\n');
            if (!source) throw new Error('There is no project feed content to summarize.');
            const providerResponse = await runWithTimeout(
              `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${googleApiKey}`,
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ contents: [{ parts: [{ text: `Summarize this project feed in Russian using 3-5 concise bullets.\n\n${source.slice(0, 12000)}` }] }] }),
              },
              30000,
            );
            const providerBody = await providerResponse.json().catch(() => ({}));
            const summary = providerBody?.candidates?.[0]?.content?.parts?.[0]?.text;
            if (!providerResponse.ok || typeof summary !== 'string' || !summary.trim()) throw new Error('AI provider returned no summary.');
            const { error: summaryError } = await admin.from('feed_items').insert({
              project_id: workflow.project_id,
              author_id: user.id,
              kind: 'text',
              title: `Сводка: ${workflow.name}`,
              body: summary.trim().slice(0, 4000),
              metadata: { source: 'workflow-ai', workflow_id: workflow.id },
            });
            if (summaryError) throw summaryError;
            details.push('AI summary added to the project feed.');
            continue;
          }

          if (name.includes('notify') || name.includes('уведом')) {
            const memberIds = new Set<string>([project?.owner_id, user.id].filter(isUuid));
            const { data: projectMembers } = await admin
              .from('project_members')
              .select('user_id')
              .eq('project_id', workflow.project_id);
            for (const member of projectMembers || []) if (isUuid(member.user_id)) memberIds.add(member.user_id);
            memberIds.delete(user.id);
            const ids = [...memberIds];
            const { data: tokens, error: tokenError } = ids.length
              ? await admin.from('push_tokens').select('token').in('user_id', ids).eq('is_active', true)
              : { data: [], error: null };
            if (tokenError) throw tokenError;
            if (tokens?.length) {
              const pushResponse = await runWithTimeout(
                'https://exp.host/--/api/v2/push/send',
                {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(tokens.map((token) => ({
                    to: token.token,
                    title: workflow.name,
                    body: safeText(action.config?.message, `Обновление проекта «${project?.title || 'Проект'}»`),
                    data: { type: 'workflow', workflowId: workflow.id, projectId: workflow.project_id },
                    sound: 'default',
                  }))),
                },
                10000,
              );
              if (!pushResponse.ok) throw new Error('Push provider request failed.');
            }
            details.push(`Members notified: ${tokens?.length || 0}.`);
          }
        }

        const detailText = details.join(' ');
        await admin.from('workflow_runs').update({
          status: 'success',
          details: detailText || 'Workflow completed.',
          finished_at: new Date().toISOString(),
        }).eq('id', runId);
        results.push({ workflowId: workflow.id, runId, status: 'success', details: detailText || 'Workflow completed.' });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Workflow execution failed.';
        if (runId) {
          await admin.from('workflow_runs').update({
            status: 'failed',
            details: message.slice(0, 1000),
            finished_at: new Date().toISOString(),
          }).eq('id', runId);
        }
        results.push({ workflowId: workflow.id, runId, status: 'failed', details: message.slice(0, 1000) });
      }
    }

    const failed = results.filter((result) => result.status === 'failed');
    return json({ ok: failed.length === 0, matched: selected.length, runs: results }, failed.length === selected.length ? 422 : 200);
  } catch (error) {
    console.error('[run-workflow]', error);
    return json({ error: 'Unable to execute workflow.' }, 500);
  }
});
