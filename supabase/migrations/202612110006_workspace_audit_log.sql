-- ============================================================
-- Workspace audit log — 2026-12-11
-- Records membership/role changes and workspace renames.
-- Readable only by workspace admins; clients cannot write rows.
-- Trigger failures are swallowed so audit logging never blocks
-- the membership/workspace operation (e.g. cascade deletes).
-- ============================================================
CREATE TABLE IF NOT EXISTS public.workspace_audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  actor_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_workspace_audit_log_workspace_created
  ON public.workspace_audit_log (workspace_id, created_at DESC);

ALTER TABLE public.workspace_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "workspace_audit_log_select_admin" ON public.workspace_audit_log;
CREATE POLICY "workspace_audit_log_select_admin" ON public.workspace_audit_log
  FOR SELECT TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()));

-- No client-side INSERT/UPDATE/DELETE: rows are written only by the
-- SECURITY DEFINER trigger functions below.
REVOKE ALL ON TABLE public.workspace_audit_log FROM public, anon, authenticated;
GRANT SELECT ON TABLE public.workspace_audit_log TO authenticated;

-- ------------------------------------------------------------
-- member added
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.workspace_audit_member_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    INSERT INTO public.workspace_audit_log (workspace_id, actor_id, action, target_user_id, metadata)
    VALUES (
      NEW.workspace_id,
      (SELECT p.id FROM public.profiles p WHERE p.id = auth.uid()),
      'member_added',
      (SELECT p.id FROM public.profiles p WHERE p.id = NEW.user_id),
      jsonb_build_object('role', NEW.role)
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspace_audit_member_added ON public.workspace_members;
CREATE TRIGGER workspace_audit_member_added
  AFTER INSERT ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.workspace_audit_member_insert();

-- ------------------------------------------------------------
-- member role changed
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.workspace_audit_member_role_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    INSERT INTO public.workspace_audit_log (workspace_id, actor_id, action, target_user_id, metadata)
    VALUES (
      NEW.workspace_id,
      (SELECT p.id FROM public.profiles p WHERE p.id = auth.uid()),
      'member_role_changed',
      (SELECT p.id FROM public.profiles p WHERE p.id = NEW.user_id),
      jsonb_build_object('old_role', OLD.role, 'new_role', NEW.role)
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspace_audit_member_role_changed ON public.workspace_members;
CREATE TRIGGER workspace_audit_member_role_changed
  AFTER UPDATE OF role ON public.workspace_members
  FOR EACH ROW
  WHEN (OLD.role IS DISTINCT FROM NEW.role)
  EXECUTE FUNCTION public.workspace_audit_member_role_change();

-- ------------------------------------------------------------
-- member removed
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.workspace_audit_member_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    -- A workspace cascade delete removes its audit rows anyway; skip the
    -- insert once the workspace itself is gone so the delete is never blocked.
    IF EXISTS (SELECT 1 FROM public.workspaces w WHERE w.id = OLD.workspace_id) THEN
      INSERT INTO public.workspace_audit_log (workspace_id, actor_id, action, target_user_id, metadata)
      VALUES (
        OLD.workspace_id,
        (SELECT p.id FROM public.profiles p WHERE p.id = auth.uid()),
        'member_removed',
        (SELECT p.id FROM public.profiles p WHERE p.id = OLD.user_id),
        jsonb_build_object('role', OLD.role)
      );
    END IF;
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS workspace_audit_member_removed ON public.workspace_members;
CREATE TRIGGER workspace_audit_member_removed
  AFTER DELETE ON public.workspace_members
  FOR EACH ROW EXECUTE FUNCTION public.workspace_audit_member_delete();

-- ------------------------------------------------------------
-- workspace renamed
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.workspace_audit_workspace_rename()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  BEGIN
    INSERT INTO public.workspace_audit_log (workspace_id, actor_id, action, target_user_id, metadata)
    VALUES (
      NEW.id,
      (SELECT p.id FROM public.profiles p WHERE p.id = auth.uid()),
      'workspace_renamed',
      NULL,
      jsonb_build_object('old_name', OLD.name, 'new_name', NEW.name)
    );
  EXCEPTION WHEN OTHERS THEN
    NULL;
  END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspace_audit_workspace_renamed ON public.workspaces;
CREATE TRIGGER workspace_audit_workspace_renamed
  AFTER UPDATE OF name ON public.workspaces
  FOR EACH ROW
  WHEN (OLD.name IS DISTINCT FROM NEW.name)
  EXECUTE FUNCTION public.workspace_audit_workspace_rename();

NOTIFY pgrst, 'reload schema';
