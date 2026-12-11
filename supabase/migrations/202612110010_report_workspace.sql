-- ============================================================
-- Workspace-scoped moderation queue for user reports
-- ============================================================

ALTER TABLE public.user_reports
  ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES public.workspaces(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS user_reports_workspace_created_idx
  ON public.user_reports (workspace_id, created_at DESC);

ALTER TABLE public.user_reports DROP CONSTRAINT IF EXISTS user_reports_status_check;
ALTER TABLE public.user_reports
  ADD CONSTRAINT user_reports_status_check
  CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')) NOT VALID;

-- Reporter flow is preserved; a report may only be attached to a workspace
-- the reporter belongs to, so outsiders cannot inject rows into another queue.
DROP POLICY IF EXISTS "Users can create their own reports" ON public.user_reports;
CREATE POLICY "Users can create their own reports" ON public.user_reports
  FOR INSERT TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND (workspace_id IS NULL OR public.is_workspace_member(workspace_id, auth.uid()))
  );

DROP POLICY IF EXISTS "Users can view their own reports" ON public.user_reports;
CREATE POLICY "Users can view their own reports" ON public.user_reports
  FOR SELECT TO authenticated
  USING (reporter_id = auth.uid());

DROP POLICY IF EXISTS "Workspace admins can view workspace reports" ON public.user_reports;
CREATE POLICY "Workspace admins can view workspace reports" ON public.user_reports
  FOR SELECT TO authenticated
  USING (
    workspace_id IS NOT NULL
    AND public.is_workspace_admin(workspace_id, auth.uid())
  );

DROP POLICY IF EXISTS "Workspace admins can update workspace reports" ON public.user_reports;
CREATE POLICY "Workspace admins can update workspace reports" ON public.user_reports
  FOR UPDATE TO authenticated
  USING (
    workspace_id IS NOT NULL
    AND public.is_workspace_admin(workspace_id, auth.uid())
  )
  WITH CHECK (
    workspace_id IS NOT NULL
    AND public.is_workspace_admin(workspace_id, auth.uid())
  );

GRANT SELECT, INSERT, UPDATE ON public.user_reports TO authenticated;

-- Only triage fields may change after a report is filed.
CREATE OR REPLACE FUNCTION public.user_reports_guard_update()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.reporter_id IS DISTINCT FROM OLD.reporter_id
    OR NEW.reported_user_id IS DISTINCT FROM OLD.reported_user_id
    OR NEW.chat_id IS DISTINCT FROM OLD.chat_id
    OR NEW.message_id IS DISTINCT FROM OLD.message_id
    OR NEW.workspace_id IS DISTINCT FROM OLD.workspace_id
    OR NEW.reason IS DISTINCT FROM OLD.reason
    OR NEW.details IS DISTINCT FROM OLD.details
    OR NEW.created_at IS DISTINCT FROM OLD.created_at
  THEN
    RAISE EXCEPTION 'Only status, reviewed_at and reviewed_by can be updated';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_reports_guard_update ON public.user_reports;
CREATE TRIGGER user_reports_guard_update
  BEFORE UPDATE ON public.user_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.user_reports_guard_update();

CREATE OR REPLACE FUNCTION public.update_report_status(p_report_id UUID, p_status TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_workspace_id UUID;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_status IS NULL OR p_status NOT IN ('open', 'reviewing', 'resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Invalid report status: %', p_status;
  END IF;

  SELECT workspace_id INTO v_workspace_id
  FROM public.user_reports
  WHERE id = p_report_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Report not found';
  END IF;

  IF v_workspace_id IS NULL THEN
    RAISE EXCEPTION 'Report is not linked to a workspace';
  END IF;

  IF NOT public.is_workspace_admin(v_workspace_id, v_uid) THEN
    RAISE EXCEPTION 'Only workspace admins can update reports';
  END IF;

  UPDATE public.user_reports
  SET status = p_status,
      reviewed_at = CASE WHEN p_status = 'open' THEN NULL ELSE NOW() END,
      reviewed_by = CASE WHEN p_status = 'open' THEN NULL ELSE v_uid END
  WHERE id = p_report_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_report_status(UUID, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_report_status(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
