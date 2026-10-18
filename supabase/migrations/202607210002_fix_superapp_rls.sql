-- ============================================================
-- Migration: Harden superapp RLS policies
-- Fixes over-permissive policies from superapp_features.sql:
--   * server_members INSERT WITH CHECK (true) — anyone could add
--     anyone (including other users) to any server with any role
--   * server_channels INSERT WITH CHECK (true) — anyone could create
--     channels in servers they don't own
--   * missing UPDATE/DELETE policies on servers and server_members
-- ============================================================

-- Helper: membership check that bypasses RLS (avoids recursion in
-- server_members policies referencing server_members).
CREATE OR REPLACE FUNCTION public.is_server_member(p_server_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.server_members
    WHERE server_id = p_server_id AND user_id = p_user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_server_admin(p_server_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.server_members
    WHERE server_id = p_server_id AND user_id = p_user_id AND role IN ('owner', 'admin')
  ) OR EXISTS (
    SELECT 1 FROM public.servers
    WHERE id = p_server_id AND owner_id = p_user_id
  );
$$;

REVOKE ALL ON FUNCTION public.is_server_member(UUID, UUID) FROM public;
REVOKE ALL ON FUNCTION public.is_server_admin(UUID, UUID) FROM public;
GRANT EXECUTE ON FUNCTION public.is_server_member(UUID, UUID) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_server_admin(UUID, UUID) TO authenticated;

-- ------------------------------------------------------------
-- SERVERS: add missing UPDATE / DELETE (owner only)
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Owner can update server" ON public.servers;
CREATE POLICY "Owner can update server" ON public.servers
  FOR UPDATE TO authenticated
  USING (auth.uid() = owner_id) WITH CHECK (auth.uid() = owner_id);

DROP POLICY IF EXISTS "Owner can delete server" ON public.servers;
CREATE POLICY "Owner can delete server" ON public.servers
  FOR DELETE TO authenticated
  USING (auth.uid() = owner_id);

-- ------------------------------------------------------------
-- SERVER MEMBERS: you may join as yourself (role 'member' only);
-- admins/owner may add anyone with any role. You may leave yourself;
-- admins may remove others.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Server members insertable by auth users" ON public.server_members;

DROP POLICY IF EXISTS "Join yourself or admin adds members" ON public.server_members;
CREATE POLICY "Join yourself or admin adds members" ON public.server_members
  FOR INSERT TO authenticated
  WITH CHECK (
    (user_id = auth.uid() AND role = 'member')
    OR public.is_server_admin(server_id, auth.uid())
  );

DROP POLICY IF EXISTS "Leave yourself or admin removes members" ON public.server_members;
CREATE POLICY "Leave yourself or admin removes members" ON public.server_members
  FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.is_server_admin(server_id, auth.uid())
  );

DROP POLICY IF EXISTS "Admin can change member roles" ON public.server_members;
CREATE POLICY "Admin can change member roles" ON public.server_members
  FOR UPDATE TO authenticated
  USING (public.is_server_admin(server_id, auth.uid()))
  WITH CHECK (public.is_server_admin(server_id, auth.uid()));

-- ------------------------------------------------------------
-- SERVER CHANNELS: only server admins/owner manage channels
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Server channels insertable by auth users" ON public.server_channels;

DROP POLICY IF EXISTS "Admins can create channels" ON public.server_channels;
CREATE POLICY "Admins can create channels" ON public.server_channels
  FOR INSERT TO authenticated
  WITH CHECK (public.is_server_admin(server_id, auth.uid()));

DROP POLICY IF EXISTS "Admins can update channels" ON public.server_channels;
CREATE POLICY "Admins can update channels" ON public.server_channels
  FOR UPDATE TO authenticated
  USING (public.is_server_admin(server_id, auth.uid()))
  WITH CHECK (public.is_server_admin(server_id, auth.uid()));

DROP POLICY IF EXISTS "Admins can delete channels" ON public.server_channels;
CREATE POLICY "Admins can delete channels" ON public.server_channels
  FOR DELETE TO authenticated
  USING (public.is_server_admin(server_id, auth.uid()));

-- ------------------------------------------------------------
-- STORIES: viewable by authenticated users only (was: everyone,
-- including anonymous API callers)
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Stories viewable by everyone" ON public.stories;

DROP POLICY IF EXISTS "Stories viewable by authenticated" ON public.stories;
CREATE POLICY "Stories viewable by authenticated" ON public.stories
  FOR SELECT TO authenticated USING (true);
