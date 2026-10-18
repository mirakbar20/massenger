-- ============================================================
-- Stability & security fixes (apply in Supabase SQL Editor)
-- ============================================================

-- ------------------------------------------------------------
-- 1. CALLS: allow callees (chat participants) to accept/reject
--    calls. Previous policy only allowed caller_id = auth.uid(),
--    so incoming calls could never be answered from the DB.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Users can update their calls" ON public.calls;
CREATE POLICY "Users can update their calls" ON public.calls
  FOR UPDATE
  USING (
    caller_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.chat_participants
      WHERE chat_participants.chat_id = calls.chat_id
        AND chat_participants.user_id = auth.uid()
    )
  );

-- ------------------------------------------------------------
-- 2. PROFILES: allow users to delete their own profile
--    ("Удалить мой аккаунт" in Settings). CASCADE removes
--    related rows (participants, messages, etc.).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Users can delete their own profile" ON public.profiles;
CREATE POLICY "Users can delete their own profile" ON public.profiles
  FOR DELETE TO authenticated
  USING (auth.uid() = id);

-- ------------------------------------------------------------
-- 3. SECURITY: block any authenticated user from calling the
--    admin functions (mass-delete of inactive accounts and
--    reading their stats). They run SECURITY DEFINER and
--    previously had no EXECUTE restrictions -> any user could
--    DELETE all inactive auth.users rows.
-- ------------------------------------------------------------
REVOKE ALL ON FUNCTION public.delete_inactive_accounts(INTEGER) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_inactive_accounts(INTEGER) TO service_role;

REVOKE ALL ON FUNCTION public.get_inactive_accounts_stats() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_inactive_accounts_stats() TO service_role;

-- ------------------------------------------------------------
-- 4. VOICE ROOMS: restrict update/delete to the creator.
--    The client now sends creator_id (auth.uid()).
-- ------------------------------------------------------------
ALTER TABLE public.voice_rooms
  ADD COLUMN IF NOT EXISTS creator_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;

DROP POLICY IF EXISTS "auth users can create rooms" ON public.voice_rooms;
CREATE POLICY "auth users can create rooms" ON public.voice_rooms
  FOR INSERT TO authenticated
  WITH CHECK (auth.uid() IS NOT NULL AND (creator_id IS NULL OR creator_id = auth.uid()));

DROP POLICY IF EXISTS "creator can update room" ON public.voice_rooms;
CREATE POLICY "creator can update room" ON public.voice_rooms
  FOR UPDATE TO authenticated
  USING (creator_id = auth.uid());

DROP POLICY IF EXISTS "creator can delete room" ON public.voice_rooms;
CREATE POLICY "creator can delete room" ON public.voice_rooms
  FOR DELETE TO authenticated
  USING (creator_id = auth.uid());

-- ------------------------------------------------------------
-- 5. MESSAGES: reactions column (JSONB) — used by the client
--    to persist emoji reactions. If message_reactions table
--    exists with TEXT FK, drop it (duplicate model).
-- ------------------------------------------------------------
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reactions JSONB DEFAULT '{}'::jsonb;

-- Message attachments, replies and rich cards are stored here. Older
-- installations did not have this column, which made image/GIF/voice
-- inserts fail even though the UI allowed sending them.
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS unlock_at TIMESTAMP WITH TIME ZONE,
  ADD COLUMN IF NOT EXISTS is_locked BOOLEAN DEFAULT false;

ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS settings JSONB DEFAULT '{}'::jsonb;

-- Group metadata is administrative data. Members may still update DM-level
-- preferences (for example wallpaper), but cannot rename or reconfigure a
-- group by crafting a direct client request.
DROP POLICY IF EXISTS "Chat admins can update chats" ON public.chats;
CREATE POLICY "Chat admins can update chats" ON public.chats
  FOR UPDATE TO authenticated
  USING (
    public.is_chat_admin(id, auth.uid())
    OR (type <> 'group' AND public.is_chat_member(id, auth.uid()))
  )
  WITH CHECK (
    public.is_chat_admin(id, auth.uid())
    OR (type <> 'group' AND public.is_chat_member(id, auth.uid()))
  );

-- Invite links must not expose all group rows to unauthenticated users.
-- Possession of the opaque UUID link is the capability; the function adds
-- only the current user and returns the target group atomically.
CREATE OR REPLACE FUNCTION public.join_chat_by_invite(p_chat_id UUID)
RETURNS public.chats
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  target_chat public.chats;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT * INTO target_chat
  FROM public.chats
  WHERE id = p_chat_id AND type = 'group';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Group not found';
  END IF;

  INSERT INTO public.chat_participants (chat_id, user_id, role)
  VALUES (p_chat_id, auth.uid(), 'member')
  ON CONFLICT (chat_id, user_id) DO NOTHING;

  RETURN target_chat;
END;
$$;

REVOKE ALL ON FUNCTION public.join_chat_by_invite(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_chat_by_invite(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_group_chat(
  p_chat_id UUID,
  p_name TEXT,
  p_username TEXT,
  p_avatar_url TEXT,
  p_member_ids UUID[]
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NULLIF(trim(p_name), '') IS NULL THEN
    RAISE EXCEPTION 'Group name is required';
  END IF;

  INSERT INTO public.chats (id, type, name, username, avatar_url)
  VALUES (p_chat_id, 'group', trim(p_name), NULLIF(lower(trim(p_username)), ''), p_avatar_url);

  INSERT INTO public.chat_participants (chat_id, user_id, role)
  VALUES (p_chat_id, auth.uid(), 'admin');

  INSERT INTO public.chat_participants (chat_id, user_id, role)
  SELECT p_chat_id, member_id, 'member'
  FROM unnest(COALESCE(p_member_ids, '{}'::uuid[])) AS member_id
  WHERE member_id <> auth.uid()
  ON CONFLICT (chat_id, user_id) DO NOTHING;

  RETURN p_chat_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_group_chat(UUID, TEXT, TEXT, TEXT, UUID[]) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_group_chat(UUID, TEXT, TEXT, TEXT, UUID[]) TO authenticated;

-- Create a DM and both participant rows atomically. The client only receives
-- the generated id after the transaction has completed, so partial chats
-- cannot be left behind when one insert fails.
CREATE OR REPLACE FUNCTION public.create_dm_chat(p_chat_id UUID, p_recipient_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_recipient_id IS NULL OR p_recipient_id = auth.uid() THEN
    RAISE EXCEPTION 'Invalid recipient';
  END IF;

  INSERT INTO public.chats (id, type)
  VALUES (p_chat_id, 'dm');

  INSERT INTO public.chat_participants (chat_id, user_id)
  VALUES (p_chat_id, auth.uid()), (p_chat_id, p_recipient_id);

  RETURN p_chat_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_dm_chat(UUID, UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_dm_chat(UUID, UUID) TO authenticated;

-- Create a project and its owner membership in one transaction.
CREATE OR REPLACE FUNCTION public.create_project_with_owner(
  p_title TEXT,
  p_subtitle TEXT,
  p_accent TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  new_project_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF NULLIF(trim(p_title), '') IS NULL THEN
    RAISE EXCEPTION 'Project title is required';
  END IF;

  INSERT INTO public.projects (title, subtitle, accent, owner_id)
  VALUES (trim(p_title), COALESCE(NULLIF(trim(p_subtitle), ''), ''), COALESCE(NULLIF(trim(p_accent), ''), '#22D3EE'), auth.uid())
  RETURNING id INTO new_project_id;

  INSERT INTO public.project_members (project_id, user_id, role)
  VALUES (new_project_id, auth.uid(), 'owner');

  RETURN new_project_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_project_with_owner(TEXT, TEXT, TEXT) TO authenticated;

-- Project files: metadata is scoped by project membership; binary data lives
-- in a private bucket and is exposed only through short-lived signed URLs.
CREATE TABLE IF NOT EXISTS public.project_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  uploaded_by UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,
  mime_type TEXT DEFAULT 'application/octet-stream',
  size_bytes BIGINT,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.project_files ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "project_files_select" ON public.project_files;
CREATE POLICY "project_files_select" ON public.project_files
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.projects
      WHERE public.projects.id = project_files.project_id
        AND (
          public.projects.owner_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.project_members
            WHERE public.project_members.project_id = project_files.project_id
              AND public.project_members.user_id = auth.uid()
          )
        )
    )
  );

DROP POLICY IF EXISTS "project_files_insert" ON public.project_files;
CREATE POLICY "project_files_insert" ON public.project_files
  FOR INSERT TO authenticated
  WITH CHECK (
    uploaded_by = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.projects
      WHERE public.projects.id = project_files.project_id
        AND (
          public.projects.owner_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.project_members
            WHERE public.project_members.project_id = project_files.project_id
              AND public.project_members.user_id = auth.uid()
          )
        )
    )
  );

DROP POLICY IF EXISTS "project_files_delete" ON public.project_files;
CREATE POLICY "project_files_delete" ON public.project_files
  FOR DELETE TO authenticated
  USING (
    uploaded_by = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.projects
      WHERE public.projects.id = project_files.project_id
        AND public.projects.owner_id = auth.uid()
    )
  );

INSERT INTO storage.buckets (id, name, public)
VALUES ('project-files', 'project-files', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "project files upload own folder" ON storage.objects;
CREATE POLICY "project files upload own folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'project-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "project members read files" ON storage.objects;
CREATE POLICY "project members read files" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'project-files'
    AND EXISTS (
      SELECT 1 FROM public.projects
      WHERE public.projects.id::text = (storage.foldername(name))[2]
        AND (
          public.projects.owner_id = auth.uid()
          OR EXISTS (
            SELECT 1 FROM public.project_members
            WHERE public.project_members.project_id = public.projects.id
              AND public.project_members.user_id = auth.uid()
          )
        )
    )
  );

DROP POLICY IF EXISTS "project files update own objects" ON storage.objects;
CREATE POLICY "project files update own objects" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'project-files' AND owner = auth.uid());

DROP POLICY IF EXISTS "project files delete own objects" ON storage.objects;
CREATE POLICY "project files delete own objects" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'project-files' AND owner = auth.uid());

DROP POLICY IF EXISTS "feed_delete" ON public.feed_items;
CREATE POLICY "feed_delete" ON public.feed_items
  FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.projects
      WHERE public.projects.id = feed_items.project_id
        AND public.projects.owner_id = auth.uid()
    )
  );

DROP TABLE IF EXISTS public.message_reactions CASCADE;

-- ------------------------------------------------------------
-- 5b. MESSAGES/CHATS: encryption flags (encryption.sql was
--     never applied on this database — client falls back to
--     content-shape detection until this runs).
-- ------------------------------------------------------------
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS is_encrypted BOOLEAN DEFAULT false;
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS is_encrypted BOOLEAN DEFAULT false;

-- ------------------------------------------------------------
-- 6. STORAGE: chat-media bucket for images/voice/files.
--    Participants of a chat can read/write their own files;
--    all authenticated users can read (public URLs).
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', true)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "authenticated can upload chat media" ON storage.objects;
CREATE POLICY "authenticated can upload chat media" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "authenticated can read chat media" ON storage.objects;
CREATE POLICY "authenticated can read chat media" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "users can update own chat media" ON storage.objects;
CREATE POLICY "users can update own chat media" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'chat-media' AND owner = auth.uid());

DROP POLICY IF EXISTS "users can delete own chat media" ON storage.objects;
CREATE POLICY "users can delete own chat media" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'chat-media' AND owner = auth.uid());

-- Enforce the group-level "admins only" switch at the database boundary.
-- This remains effective even if a modified client bypasses the UI.
DROP POLICY IF EXISTS "Group sending permissions" ON public.messages;
CREATE POLICY "Group sending permissions" ON public.messages
  AS RESTRICTIVE
  FOR INSERT TO authenticated
  WITH CHECK (
    NOT EXISTS (
      SELECT 1 FROM public.chats
      WHERE public.chats.id = messages.chat_id
        AND public.chats.type = 'group'
        AND COALESCE(public.chats.settings->>'onlyAdminsCanSend', 'false') = 'true'
    )
    OR public.is_chat_admin(messages.chat_id, auth.uid())
  );
