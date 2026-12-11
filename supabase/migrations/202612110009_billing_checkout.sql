-- ============================================================
-- Paid plan checkout sessions — 2026-12-11
-- Rows are written only by the billing-checkout edge function via the
-- service role. Workspace admins may read their workspace's sessions.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.billing_checkout_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES public.plans(id),
  provider TEXT NOT NULL DEFAULT 'stripe',
  provider_session_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','completed','expired','canceled')),
  url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS billing_checkout_sessions_workspace_created_idx
  ON public.billing_checkout_sessions (workspace_id, created_at DESC);

ALTER TABLE public.billing_checkout_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "billing_checkout_sessions_select_admin" ON public.billing_checkout_sessions;
CREATE POLICY "billing_checkout_sessions_select_admin" ON public.billing_checkout_sessions
  FOR SELECT TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()));

REVOKE INSERT, UPDATE, DELETE ON public.billing_checkout_sessions FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
