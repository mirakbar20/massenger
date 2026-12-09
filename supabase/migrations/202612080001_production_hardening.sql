-- ============================================================
-- Production hardening — 2026-12-08
-- Idempotent. Apply with Supabase → SQL Editor → Run.
--
-- Covers the server-side findings of the 2026-12-08 audit:
--   1. Anyone authenticated could insert themselves into any known chat
--      (direct chat_participants INSERT). Only admins / SECURITY DEFINER
--      RPCs may add participants now.
--   2. Call room names are namespaced so a call row cannot be pointed at a
--      private voice room to bypass its access code.
--   3. Messages cannot be moved to another chat/sender on UPDATE.
--   4. Voice-room access codes are no longer selectable by clients.
--   5. Client-chosen calls.room_name must stay in the `call-…` namespace.
--   6. Users may not self-grant premium/bot flags on profiles.
--   7. set_chat_wallpaper() now requires chat membership + safe search_path.
--   8. World-readable superapp server_members / server_channels policies
--      are scoped to actual members.
-- ============================================================

-- ------------------------------------------------------------
-- 1. chat_participants: direct self-insert is not an invite path.
--    create_dm_chat / create_group_chat / join_chat_by_invite are
--    SECURITY DEFINER and keep working.
-- ------------------------------------------------------------
ALTER TABLE public.chat_participants
  ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.chat_participants
  ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE;

DROP POLICY IF EXISTS "Users can add themselves or admins can add others" ON public.chat_participants;
DROP POLICY IF EXISTS "participants_insert" ON public.chat_participants;
DROP POLICY IF EXISTS "Only chat admins can insert participants directly" ON public.chat_participants;
CREATE POLICY "Only chat admins can insert participants directly" ON public.chat_participants
  FOR INSERT TO authenticated
  WITH CHECK (public.is_chat_admin(chat_id, auth.uid()));

-- Defense in depth: a direct insert cannot mint a non-member role in a chat
-- that already has participants. Empty chats are allowed so the SECURITY
-- DEFINER create_group_chat() can insert its creator as admin.
CREATE OR REPLACE FUNCTION public.chat_participants_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NEW.role <> 'member'
     AND EXISTS (SELECT 1 FROM public.chat_participants WHERE chat_id = NEW.chat_id)
     AND NOT public.is_chat_admin(NEW.chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only chat admins can add non-member participants';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_participants_insert_guard ON public.chat_participants;
CREATE TRIGGER chat_participants_insert_guard
  BEFORE INSERT ON public.chat_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.chat_participants_insert_guard();

-- The UPDATE policy only checks user_id/role. Without this trigger a member can
-- rewrite their own row's chat_id to a known chat UUID and join it, bypassing
-- the INSERT policy above.
CREATE OR REPLACE FUNCTION public.chat_participants_protect_identity()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.chat_id IS DISTINCT FROM OLD.chat_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
    RAISE EXCEPTION 'chat_participants.chat_id and user_id are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_participants_protect_identity ON public.chat_participants;
CREATE TRIGGER chat_participants_protect_identity
  BEFORE UPDATE ON public.chat_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.chat_participants_protect_identity();

CREATE INDEX IF NOT EXISTS chat_participants_user_chat_idx
  ON public.chat_participants (user_id, chat_id);

-- ------------------------------------------------------------
-- 2. calls.room_name namespace + immutability
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calls_validate_room_name()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.room_name IS NOT NULL
     AND NEW.room_name !~ '^call-[A-Za-z0-9_-]{1,120}$' THEN
    RAISE EXCEPTION 'Call room_name must use the call- namespace';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS calls_validate_room_name ON public.calls;
CREATE TRIGGER calls_validate_room_name
  BEFORE INSERT OR UPDATE ON public.calls
  FOR EACH ROW
  EXECUTE FUNCTION public.calls_validate_room_name();

CREATE OR REPLACE FUNCTION public.calls_protect_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.caller_id IS DISTINCT FROM OLD.caller_id
     OR NEW.chat_id IS DISTINCT FROM OLD.chat_id
     OR NEW.room_name IS DISTINCT FROM OLD.room_name THEN
    RAISE EXCEPTION 'caller_id, chat_id and room_name cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS calls_protect_immutable_fields ON public.calls;
CREATE TRIGGER calls_protect_immutable_fields
  BEFORE UPDATE ON public.calls
  FOR EACH ROW
  EXECUTE FUNCTION public.calls_protect_immutable_fields();

-- ------------------------------------------------------------
-- 3. messages: immutable identity fields
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.messages_protect_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.chat_id IS DISTINCT FROM OLD.chat_id
     OR NEW.sender_id IS DISTINCT FROM OLD.sender_id
     OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.client_message_id IS DISTINCT FROM OLD.client_message_id THEN
    RAISE EXCEPTION 'Message chat_id/sender_id/created_at/client_message_id are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS messages_protect_immutable_fields ON public.messages;
CREATE TRIGGER messages_protect_immutable_fields
  BEFORE UPDATE ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.messages_protect_immutable_fields();

-- ------------------------------------------------------------
-- 4. voice_rooms: access_code is server-only
-- ------------------------------------------------------------
REVOKE SELECT ON public.voice_rooms FROM public, anon, authenticated;
GRANT SELECT (
  id,
  name,
  topic,
  created_by,
  creator_id,
  participants_count,
  is_active,
  is_private,
  created_at
) ON public.voice_rooms TO authenticated;

-- Realtime broadcasts full rows regardless of column grants, which would leak
-- access_code to every authenticated subscriber. The client polls the room list
-- instead (15s) rather than subscribing to this table.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'voice_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.voice_rooms;
  END IF;
END $$;

-- ------------------------------------------------------------
-- 5. profiles: users cannot self-grant premium/bot flags
-- ------------------------------------------------------------
REVOKE UPDATE (is_premium, is_bot) ON public.profiles FROM public, anon, authenticated;

-- ------------------------------------------------------------
-- 6. set_chat_wallpaper: membership check + safe search_path
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_chat_wallpaper(
  p_chat_id UUID,
  p_wallpaper_url TEXT
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_chat_member(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;
  UPDATE public.chats
  SET wallpaper_url = p_wallpaper_url
  WHERE id = p_chat_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_chat_wallpaper(UUID, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_wallpaper(UUID, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- 7. superapp server visibility (only where the superapp schema exists;
--    production does not currently have servers/server_members)
-- ------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.server_members') IS NOT NULL
     AND to_regprocedure('public.is_server_member(uuid,uuid)') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Server members viewable by everyone" ON public.server_members;
    DROP POLICY IF EXISTS "Server members viewable by members" ON public.server_members;
    CREATE POLICY "Server members viewable by members" ON public.server_members
      FOR SELECT TO authenticated
      USING (public.is_server_member(server_id, auth.uid()));
  END IF;

  IF to_regclass('public.server_channels') IS NOT NULL
     AND to_regprocedure('public.is_server_member(uuid,uuid)') IS NOT NULL THEN
    DROP POLICY IF EXISTS "Server channels viewable by everyone" ON public.server_channels;
    DROP POLICY IF EXISTS "Server channels viewable by members" ON public.server_channels;
    CREATE POLICY "Server channels viewable by members" ON public.server_channels
      FOR SELECT TO authenticated
      USING (public.is_server_member(server_id, auth.uid()));
  END IF;
END $$;

-- Make PostgREST see the new grants/policies immediately.
NOTIFY pgrst, 'reload schema';

-- ============================================================
-- Verification after applying:
--   SELECT policyname FROM pg_policies
--    WHERE schemaname='public' AND tablename='chat_participants';
--   SELECT has_column_privilege('authenticated', 'public.voice_rooms', 'access_code', 'SELECT');
--     -- expected: false
--   SELECT has_column_privilege('authenticated', 'public.profiles', 'is_premium', 'UPDATE');
--     -- expected: false
-- ============================================================
