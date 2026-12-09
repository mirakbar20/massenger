-- ============================================================
-- Migration: Security hardening (2026-07-18)
-- Closes exploitable holes found in the security audit. Idempotent and
-- defensive (guards for objects that may or may not exist in the live DB).
-- ============================================================

-- ------------------------------------------------------------
-- C2: destructive/admin RPCs must NOT be callable by clients
-- ------------------------------------------------------------
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT oid::regprocedure AS sig
    FROM pg_proc
    WHERE proname IN ('delete_inactive_accounts', 'get_inactive_accounts_stats')
      AND pronamespace = 'public'::regnamespace
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', r.sig);
    BEGIN EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon, authenticated', r.sig); EXCEPTION WHEN OTHERS THEN NULL; END;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- C1: bot api_token must not be world-readable
-- ------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.bots') IS NOT NULL THEN
    -- Remove any permissive "everyone can read" policy.
    DROP POLICY IF EXISTS "Bots viewable by everyone" ON public.bots;
    DROP POLICY IF EXISTS "bots_select_public" ON public.bots;
    -- Creator-only SELECT (covers whichever owner column exists).
    DROP POLICY IF EXISTS "bots_select_owner" ON public.bots;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bots' AND column_name='creator_id') THEN
      EXECUTE 'CREATE POLICY "bots_select_owner" ON public.bots FOR SELECT TO authenticated USING (creator_id = auth.uid())';
    ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='bots' AND column_name='created_by') THEN
      EXECUTE 'CREATE POLICY "bots_select_owner" ON public.bots FOR SELECT TO authenticated USING (created_by = auth.uid())';
    END IF;
  END IF;
END $$;

-- ------------------------------------------------------------
-- H2: project_members readable only by members / project owners
-- ------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.project_members') IS NOT NULL THEN
    DROP POLICY IF EXISTS "members_select" ON public.project_members;
    DROP POLICY IF EXISTS "project_members_select" ON public.project_members;
    EXECUTE $p$
      CREATE POLICY "project_members_select" ON public.project_members
      FOR SELECT TO authenticated
      USING (
        user_id = auth.uid()
        OR project_id IN (SELECT id FROM public.projects WHERE owner_id = auth.uid())
      )
    $p$;
  END IF;
END $$;

-- ------------------------------------------------------------
-- H3: Discord-style servers / stories — stop world access & self-elevation
-- ------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.server_members') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Server members insertable by auth users" ON public.server_members;
    DROP POLICY IF EXISTS "server_members_insert" ON public.server_members;
    -- You may only add YOURSELF, and never as owner/admin via direct insert.
    EXECUTE $p$
      CREATE POLICY "server_members_insert" ON public.server_members
      FOR INSERT TO authenticated
      WITH CHECK (user_id = auth.uid() AND (role IS NULL OR role = 'member'))
    $p$;
    DROP POLICY IF EXISTS "Servers members viewable by everyone" ON public.server_members;
  END IF;

  IF to_regclass('public.server_channels') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Server channels insertable by auth users" ON public.server_channels;
  END IF;

  IF to_regclass('public.stories') IS NOT NULL THEN
    -- Restrict story visibility to the author (contacts-scoping can come later).
    DROP POLICY IF EXISTS "Stories viewable by everyone" ON public.stories;
    DROP POLICY IF EXISTS "stories_select" ON public.stories;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='stories' AND column_name='user_id') THEN
      EXECUTE 'CREATE POLICY "stories_select" ON public.stories FOR SELECT TO authenticated USING (user_id = auth.uid())';
    END IF;
  END IF;
END $$;

-- ------------------------------------------------------------
-- M3: chat wallpaper — only members may change it
-- ------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname='set_chat_wallpaper' AND pronamespace='public'::regnamespace) THEN
    -- Recreate with a membership guard.
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.set_chat_wallpaper(p_chat_id uuid, p_url text)
      RETURNS void
      LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
      AS $body$
      BEGIN
        IF public.is_chat_member(p_chat_id) THEN
          UPDATE public.chats SET wallpaper_url = p_url WHERE id = p_chat_id;
        END IF;
      END;
      $body$;
    $fn$;
  END IF;
END $$;

-- ------------------------------------------------------------
-- M4: voice_rooms — only the creator may update/delete
-- ------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.voice_rooms') IS NOT NULL THEN
    DROP POLICY IF EXISTS "voice_rooms_update" ON public.voice_rooms;
    DROP POLICY IF EXISTS "voice_rooms_delete" ON public.voice_rooms;
    DROP POLICY IF EXISTS "Rooms updatable by creator" ON public.voice_rooms;
    DROP POLICY IF EXISTS "Rooms deletable by creator" ON public.voice_rooms;
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='voice_rooms' AND column_name='created_by') THEN
      EXECUTE 'CREATE POLICY "voice_rooms_update" ON public.voice_rooms FOR UPDATE TO authenticated USING (created_by = auth.uid()::text)';
      EXECUTE 'CREATE POLICY "voice_rooms_delete" ON public.voice_rooms FOR DELETE TO authenticated USING (created_by = auth.uid()::text)';
    END IF;
  END IF;
END $$;

-- ------------------------------------------------------------
-- H6: chat_participants — stop self-joining arbitrary chats.
-- Creation now goes through SECURITY DEFINER RPCs; direct INSERT is
-- limited to existing members (e.g. adding people to a group you're in).
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "participants_insert" ON public.chat_participants;
CREATE POLICY "participants_insert" ON public.chat_participants
  FOR INSERT TO authenticated
  WITH CHECK (public.is_chat_member(chat_id));

-- Create-or-reuse a 1:1 chat with another user.
CREATE OR REPLACE FUNCTION public.create_direct_chat(_other_user_id uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _me uuid := auth.uid();
  _chat uuid;
BEGIN
  IF _me IS NULL OR _other_user_id IS NULL OR _other_user_id = _me THEN
    RETURN NULL;
  END IF;

  -- Reuse an existing DM between the two users if one exists.
  SELECT c.id INTO _chat
  FROM public.chats c
  JOIN public.chat_participants a ON a.chat_id = c.id AND a.user_id = _me
  JOIN public.chat_participants b ON b.chat_id = c.id AND b.user_id = _other_user_id
  WHERE c.type = 'dm'
  LIMIT 1;

  IF _chat IS NOT NULL THEN
    RETURN _chat;
  END IF;

  INSERT INTO public.chats (type) VALUES ('dm') RETURNING id INTO _chat;
  INSERT INTO public.chat_participants (chat_id, user_id, role) VALUES
    (_chat, _me, 'member'),
    (_chat, _other_user_id, 'member');
  RETURN _chat;
END;
$$;

-- Create a group chat with an initial member list.
CREATE OR REPLACE FUNCTION public.create_group_chat(
  _name text,
  _username text,
  _avatar_url text,
  _member_ids uuid[]
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  _me uuid := auth.uid();
  _chat uuid;
  _m uuid;
BEGIN
  IF _me IS NULL THEN RETURN NULL; END IF;

  INSERT INTO public.chats (type, name, username, avatar_url)
  VALUES ('group', _name, NULLIF(_username, ''), NULLIF(_avatar_url, ''))
  RETURNING id INTO _chat;

  INSERT INTO public.chat_participants (chat_id, user_id, role) VALUES (_chat, _me, 'admin');

  IF _member_ids IS NOT NULL THEN
    FOREACH _m IN ARRAY _member_ids LOOP
      IF _m IS NOT NULL AND _m <> _me THEN
        INSERT INTO public.chat_participants (chat_id, user_id, role)
        VALUES (_chat, _m, 'member')
        ON CONFLICT (chat_id, user_id) DO NOTHING;
      END IF;
    END LOOP;
  END IF;

  RETURN _chat;
END;
$$;
