-- ============================================================
-- Workflow backend: durable definitions, runs and idempotency
-- ============================================================

ALTER TABLE public.workflows
  ADD COLUMN IF NOT EXISTS nodes JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

CREATE TABLE IF NOT EXISTS public.workflow_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workflow_id UUID NOT NULL REFERENCES public.workflows(id) ON DELETE CASCADE,
  triggered_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  event_key TEXT,
  status TEXT NOT NULL DEFAULT 'running'
    CHECK (status IN ('running', 'success', 'failed')),
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);

ALTER TABLE public.workflow_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "project members can view workflow runs" ON public.workflow_runs;
CREATE POLICY "project members can view workflow runs"
  ON public.workflow_runs FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.workflows w
      JOIN public.projects p ON p.id = w.project_id
      WHERE w.id = workflow_runs.workflow_id
        AND (
          p.owner_id = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.project_members pm
            WHERE pm.project_id = w.project_id
              AND pm.user_id = auth.uid()
          )
        )
    )
  );

-- Clearing a project's run history is available to the same users who can
-- manage its workflows. Inserts and updates stay server-only so clients
-- cannot forge successful executions.
DROP POLICY IF EXISTS "project members can delete workflow runs" ON public.workflow_runs;
CREATE POLICY "project members can delete workflow runs"
  ON public.workflow_runs FOR DELETE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.workflows w
      JOIN public.projects p ON p.id = w.project_id
      WHERE w.id = workflow_runs.workflow_id
        AND (
          p.owner_id = auth.uid()
          OR EXISTS (
            SELECT 1
            FROM public.project_members pm
            WHERE pm.project_id = w.project_id
              AND pm.user_id = auth.uid()
          )
        )
    )
  );

CREATE INDEX IF NOT EXISTS idx_workflow_runs_workflow_created
  ON public.workflow_runs(workflow_id, created_at DESC);

-- Webhook providers retry deliveries. A non-null event key is unique per
-- workflow, so retrying the same event cannot create duplicate side effects.
CREATE UNIQUE INDEX IF NOT EXISTS idx_workflow_runs_event_key
  ON public.workflow_runs(workflow_id, event_key)
  WHERE event_key IS NOT NULL;
