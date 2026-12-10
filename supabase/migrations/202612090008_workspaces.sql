-- ============================================================
-- Workspaces, roles and invites — 2026-12-10
-- ============================================================
CREATE TABLE IF NOT EXISTS public.workspaces (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  owner_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.workspace_members (
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','admin','member','guest')),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.workspace_invites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  token UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin','member','guest')),
  created_by UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '7 days'),
  max_uses INTEGER NOT NULL DEFAULT 20,
  uses INTEGER NOT NULL DEFAULT 0,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES public.workspaces(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.is_workspace_member(p_workspace_id UUID, p_user_id UUID)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id = p_workspace_id AND user_id = p_user_id
  )
$$;

CREATE OR REPLACE FUNCTION public.is_workspace_admin(p_workspace_id UUID, p_user_id UUID)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id = p_workspace_id
      AND user_id = p_user_id
      AND role IN ('owner','admin')
  )
$$;

ALTER TABLE public.workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_invites ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "workspaces_select_member" ON public.workspaces;
CREATE POLICY "workspaces_select_member" ON public.workspaces
  FOR SELECT TO authenticated USING (public.is_workspace_member(id, auth.uid()));
DROP POLICY IF EXISTS "workspaces_insert_owner" ON public.workspaces;
CREATE POLICY "workspaces_insert_owner" ON public.workspaces
  FOR INSERT TO authenticated WITH CHECK (owner_id = auth.uid());
DROP POLICY IF EXISTS "workspaces_update_admin" ON public.workspaces;
CREATE POLICY "workspaces_update_admin" ON public.workspaces
  FOR UPDATE TO authenticated USING (public.is_workspace_admin(id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(id, auth.uid()));
DROP POLICY IF EXISTS "workspaces_delete_owner" ON public.workspaces;
CREATE POLICY "workspaces_delete_owner" ON public.workspaces
  FOR DELETE TO authenticated USING (owner_id = auth.uid());

DROP POLICY IF EXISTS "workspace_members_select" ON public.workspace_members;
CREATE POLICY "workspace_members_select" ON public.workspace_members
  FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));
DROP POLICY IF EXISTS "workspace_members_insert_admin" ON public.workspace_members;
CREATE POLICY "workspace_members_insert_admin" ON public.workspace_members
  FOR INSERT TO authenticated WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));
DROP POLICY IF EXISTS "workspace_members_update_admin" ON public.workspace_members;
CREATE POLICY "workspace_members_update_admin" ON public.workspace_members
  FOR UPDATE TO authenticated USING (public.is_workspace_admin(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));
DROP POLICY IF EXISTS "workspace_members_delete" ON public.workspace_members;
CREATE POLICY "workspace_members_delete" ON public.workspace_members
  FOR DELETE TO authenticated USING (
    (user_id = auth.uid() AND role <> 'owner')
    OR public.is_workspace_admin(workspace_id, auth.uid())
  );

DROP POLICY IF EXISTS "workspace_invites_admin" ON public.workspace_invites;
CREATE POLICY "workspace_invites_admin" ON public.workspace_invites
  FOR ALL TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()))
  WITH CHECK (public.is_workspace_admin(workspace_id, auth.uid()));

DROP POLICY IF EXISTS "projects_workspace_select" ON public.projects;
CREATE POLICY "projects_workspace_select" ON public.projects
  FOR SELECT TO authenticated
  USING (workspace_id IS NOT NULL AND public.is_workspace_member(workspace_id, auth.uid()));

DROP POLICY IF EXISTS "tasks_workspace_select" ON public.tasks;
CREATE POLICY "tasks_workspace_select" ON public.tasks
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = tasks.project_id
        AND p.workspace_id IS NOT NULL
        AND public.is_workspace_member(p.workspace_id, auth.uid())
    )
  );

CREATE OR REPLACE FUNCTION public.create_workspace(p_name TEXT)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id UUID := gen_random_uuid();
  v_name TEXT := btrim(COALESCE(p_name, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF v_name = '' THEN v_name := 'Мой workspace'; END IF;
  INSERT INTO public.workspaces (id, name, slug, owner_id)
  VALUES (v_id, left(v_name, 80), 'ws-' || replace(v_id::text, '-', ''), auth.uid());
  INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES (v_id, auth.uid(), 'owner');
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_workspace_invite(p_workspace_id UUID, p_role TEXT DEFAULT 'member')
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_token UUID := gen_random_uuid(); v_role TEXT := COALESCE(p_role, 'member');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_workspace_admin(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only workspace admins can invite';
  END IF;
  IF v_role NOT IN ('admin','member','guest') THEN v_role := 'member'; END IF;
  INSERT INTO public.workspace_invites (workspace_id, token, role, created_by)
  VALUES (p_workspace_id, v_token, v_role, auth.uid());
  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_workspace_by_invite(p_token UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_invite public.workspace_invites%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v_invite FROM public.workspace_invites WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invite not found'; END IF;
  IF v_invite.revoked OR v_invite.expires_at < NOW() OR v_invite.uses >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Invite expired';
  END IF;
  INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES (v_invite.workspace_id, auth.uid(), v_invite.role)
  ON CONFLICT (workspace_id, user_id) DO NOTHING;
  UPDATE public.workspace_invites SET uses = uses + 1 WHERE id = v_invite.id;
  RETURN v_invite.workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_workspace(TEXT) FROM public, anon;
REVOKE ALL ON FUNCTION public.create_workspace_invite(UUID, TEXT) FROM public, anon;
REVOKE ALL ON FUNCTION public.join_workspace_by_invite(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_workspace(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_workspace_invite(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.join_workspace_by_invite(UUID) TO authenticated;

INSERT INTO public.workspaces (id, name, slug, owner_id)
SELECT gen_random_uuid(),
       left(COALESCE(NULLIF(p.full_name, ''), NULLIF(p.username, ''), 'Мой workspace'), 80),
       'ws-' || replace(gen_random_uuid()::text, '-', ''),
       p.id
FROM public.profiles p
WHERE EXISTS (SELECT 1 FROM public.projects pr WHERE pr.owner_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM public.workspaces w WHERE w.owner_id = p.id);

INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT w.id, w.owner_id, 'owner' FROM public.workspaces w
ON CONFLICT (workspace_id, user_id) DO NOTHING;

UPDATE public.projects pr
SET workspace_id = w.id
FROM public.workspaces w
WHERE w.owner_id = pr.owner_id AND pr.workspace_id IS NULL;

INSERT INTO public.workspace_members (workspace_id, user_id, role)
SELECT DISTINCT pr.workspace_id, pm.user_id, 'member'
FROM public.project_members pm
JOIN public.projects pr ON pr.id = pm.project_id
WHERE pr.workspace_id IS NOT NULL
ON CONFLICT (workspace_id, user_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';
