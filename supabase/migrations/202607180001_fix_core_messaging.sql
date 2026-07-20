-- ============================================================
-- Migration: Fix core messaging (2026-07-18)
-- Fixes the critical bugs that broke 1:1/group chat:
--   * adds messages.metadata (reply threading) — code inserted a
--     non-existent column, so every text send was rolled back
--   * replaces the broken message_reactions table (TEXT->UUID FK
--     mismatch) with the JSONB messages.reactions the client uses
--   * replaces the wide-open "USING (true)" RLS with per-membership
--     policies, using a SECURITY DEFINER helper to avoid the
--     chats<->chat_participants recursion that plagued earlier tries
--   * adds an index on messages(chat_id, created_at) for fast history
--   * denormalizes last message + adds last_read_at so the chat list
--     can show previews / unread badges / read receipts cheaply
--
-- Idempotent: safe to run multiple times and safe on the live DB.
-- ============================================================

-- ------------------------------------------------------------
-- 1. messages.metadata (reply threading, forward info, etc.)
-- ------------------------------------------------------------
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb;

-- Make sure the columns the client relies on exist (older DBs)
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS reactions JSONB DEFAULT '{}'::jsonb;
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'text';
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'sent';

-- ------------------------------------------------------------
-- 2. Reactions: standardize on the JSONB messages.reactions map.
--    The separate message_reactions table had a TEXT->UUID FK
--    mismatch and never applied; drop it to avoid confusion.
-- ------------------------------------------------------------
DROP TABLE IF EXISTS public.message_reactions CASCADE;

-- ------------------------------------------------------------
-- 3. Performance index for message history / pagination
-- ------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_messages_chat_created
  ON public.messages (chat_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_chat_participants_user
  ON public.chat_participants (user_id);

-- ------------------------------------------------------------
-- 4. Chat-list support: last message preview + unread + sort
-- ------------------------------------------------------------
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS last_message_text TEXT;
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS last_message_at TIMESTAMP WITH TIME ZONE;
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS last_message_sender_id UUID;

-- Per-participant read cursor -> powers unread counts AND read receipts
ALTER TABLE public.chat_participants
  ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMP WITH TIME ZONE
  DEFAULT timezone('utc'::text, now());

-- Keep chats.last_message_* fresh whenever a message is inserted.
CREATE OR REPLACE FUNCTION public.on_message_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  UPDATE public.chats
  SET
    last_message_text = CASE
      WHEN NEW.type = 'image' THEN '📷 Фото'
      WHEN NEW.type = 'gif'   THEN 'GIF'
      WHEN NEW.type = 'video' THEN '🎥 Видео'
      WHEN NEW.type = 'file'  THEN '📎 Файл'
      WHEN NEW.type = 'voice' THEN '🎤 Голосовое сообщение'
      ELSE left(COALESCE(NEW.content, ''), 120)
    END,
    last_message_at = NEW.created_at,
    last_message_sender_id = NEW.sender_id,
    updated_at = NEW.created_at
  WHERE id = NEW.chat_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_on_message_insert ON public.messages;
CREATE TRIGGER trg_on_message_insert
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.on_message_insert();

-- ------------------------------------------------------------
-- 5. SECURITY DEFINER membership helper (breaks RLS recursion)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_chat_member(_chat_id UUID)
RETURNS boolean
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.chat_participants
    WHERE chat_id = _chat_id AND user_id = auth.uid()
  );
$$;

-- Mark a chat as read for the current user (for unread badges/receipts)
CREATE OR REPLACE FUNCTION public.mark_chat_read(_chat_id UUID)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.chat_participants
  SET last_read_at = timezone('utc'::text, now())
  WHERE chat_id = _chat_id AND user_id = auth.uid();
$$;

-- Unread counts for every chat the current user is in, in ONE round-trip
-- (avoids an N+1 count-per-chat on the chat list).
CREATE OR REPLACE FUNCTION public.get_chat_unreads()
RETURNS TABLE(chat_id UUID, unread BIGINT)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT m.chat_id, COUNT(*)::bigint AS unread
  FROM public.messages m
  JOIN public.chat_participants cp
    ON cp.chat_id = m.chat_id AND cp.user_id = auth.uid()
  WHERE m.created_at > COALESCE(cp.last_read_at, 'epoch'::timestamptz)
    AND m.sender_id <> auth.uid()
  GROUP BY m.chat_id;
$$;

-- The other participant's read cursor for a chat -> powers 1:1 read receipts
-- (double blue check). Returns the max last_read_at among *other* members.
CREATE OR REPLACE FUNCTION public.get_others_last_read(_chat_id UUID)
RETURNS TIMESTAMP WITH TIME ZONE
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT MAX(last_read_at)
  FROM public.chat_participants
  WHERE chat_id = _chat_id AND user_id <> auth.uid();
$$;

-- Toggle a reaction on a message (any chat member may react, not just the
-- sender). Updates the JSONB messages.reactions map { emoji: [userId,...] }
-- and relies on realtime UPDATE to broadcast the change to other clients.
CREATE OR REPLACE FUNCTION public.toggle_reaction(_message_id UUID, _emoji TEXT)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid   TEXT := auth.uid()::text;
  _chat  UUID;
  _react JSONB;
  _users JSONB;
BEGIN
  SELECT chat_id, COALESCE(reactions, '{}'::jsonb)
    INTO _chat, _react
    FROM public.messages WHERE id = _message_id;

  IF _chat IS NULL OR NOT public.is_chat_member(_chat) THEN
    RETURN;
  END IF;

  _users := COALESCE(_react->_emoji, '[]'::jsonb);

  IF _users ? _uid THEN
    -- already reacted -> remove
    _users := COALESCE((
      SELECT jsonb_agg(u) FROM jsonb_array_elements_text(_users) u WHERE u <> _uid
    ), '[]'::jsonb);
    IF jsonb_array_length(_users) = 0 THEN
      _react := _react - _emoji;
    ELSE
      _react := jsonb_set(_react, ARRAY[_emoji], _users);
    END IF;
  ELSE
    -- not reacted -> add
    _react := jsonb_set(_react, ARRAY[_emoji], _users || to_jsonb(_uid), true);
  END IF;

  UPDATE public.messages SET reactions = _react WHERE id = _message_id;
END;
$$;

-- ------------------------------------------------------------
-- 6. Replace the wide-open RLS with per-membership policies
-- ------------------------------------------------------------

-- PROFILES: readable by any authenticated user (needed for @search),
-- but only the owner may modify their own row.
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select" ON public.profiles;
DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_select" ON public.profiles
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "profiles_update_own" ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
CREATE POLICY "profiles_insert_own" ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

-- CHATS: only members can read/update; any authenticated user may create.
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.chats;
DROP POLICY IF EXISTS "chats_select_member" ON public.chats;
DROP POLICY IF EXISTS "chats_insert" ON public.chats;
DROP POLICY IF EXISTS "chats_update_member" ON public.chats;
CREATE POLICY "chats_select_member" ON public.chats
  FOR SELECT TO authenticated USING (public.is_chat_member(id));
CREATE POLICY "chats_insert" ON public.chats
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "chats_update_member" ON public.chats
  FOR UPDATE TO authenticated USING (public.is_chat_member(id));

-- CHAT_PARTICIPANTS: members can read the roster of their chats.
-- INSERT stays permissive so DM/group creation keeps working
-- (a chat UUID is unguessable); tighten later via an RPC.
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.chat_participants;
DROP POLICY IF EXISTS "participants_select_member" ON public.chat_participants;
DROP POLICY IF EXISTS "participants_insert" ON public.chat_participants;
DROP POLICY IF EXISTS "participants_update_own" ON public.chat_participants;
DROP POLICY IF EXISTS "participants_delete_own" ON public.chat_participants;
CREATE POLICY "participants_select_member" ON public.chat_participants
  FOR SELECT TO authenticated USING (public.is_chat_member(chat_id));
CREATE POLICY "participants_insert" ON public.chat_participants
  FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "participants_update_own" ON public.chat_participants
  FOR UPDATE TO authenticated USING (user_id = auth.uid());
CREATE POLICY "participants_delete_own" ON public.chat_participants
  FOR DELETE TO authenticated USING (user_id = auth.uid());

-- MESSAGES: only chat members can read; you may only send as yourself,
-- and only edit/delete your own messages.
DROP POLICY IF EXISTS "Allow all for authenticated users" ON public.messages;
DROP POLICY IF EXISTS "messages_select_member" ON public.messages;
DROP POLICY IF EXISTS "messages_insert_own" ON public.messages;
DROP POLICY IF EXISTS "messages_update_own" ON public.messages;
DROP POLICY IF EXISTS "messages_delete_own" ON public.messages;
CREATE POLICY "messages_select_member" ON public.messages
  FOR SELECT TO authenticated USING (public.is_chat_member(chat_id));
CREATE POLICY "messages_insert_own" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (sender_id = auth.uid() AND public.is_chat_member(chat_id));
CREATE POLICY "messages_update_own" ON public.messages
  FOR UPDATE TO authenticated USING (sender_id = auth.uid());
CREATE POLICY "messages_delete_own" ON public.messages
  FOR DELETE TO authenticated USING (sender_id = auth.uid());
