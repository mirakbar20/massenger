-- ============================================================
-- Channel/group admin-field guard — 2026-12-11
-- 1. Non-admins of a group/channel may only change wallpaper.
-- 2. Existing guard_chat_update no longer freezes username for
--    channel admins, so update_channel() can actually rename it.
-- ============================================================
-- The live schema has these legacy channel columns; keep fresh installs in sync.
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS auto_delete_interval INTEGER;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS is_channel BOOLEAN DEFAULT FALSE;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS channel_description TEXT;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS channel_subscribers_count INTEGER DEFAULT 0;

CREATE OR REPLACE FUNCTION public.guard_chat_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _is_admin boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.chat_participants
    WHERE chat_id = OLD.id AND user_id = auth.uid() AND role = 'admin'
  ) INTO _is_admin;

  NEW.id                        := OLD.id;
  NEW.type                      := OLD.type;
  NEW.is_channel                := OLD.is_channel;
  NEW.channel_subscribers_count := OLD.channel_subscribers_count;
  NEW.last_message_text         := OLD.last_message_text;
  NEW.last_message_at           := OLD.last_message_at;
  NEW.last_message_sender_id    := OLD.last_message_sender_id;
  NEW.created_at                := OLD.created_at;

  IF NOT _is_admin AND OLD.type <> 'dm' THEN
    NEW.username                 := OLD.username;
    NEW.name                     := OLD.name;
    NEW.avatar_url               := OLD.avatar_url;
    NEW.channel_description      := OLD.channel_description;
    NEW.auto_delete_interval     := OLD.auto_delete_interval;
    NEW.is_encrypted             := OLD.is_encrypted;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.chats_protect_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF OLD.type IN ('group', 'channel')
     AND NOT public.is_chat_admin(OLD.id, auth.uid())
     AND (
       NEW.type IS DISTINCT FROM OLD.type
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.username IS DISTINCT FROM OLD.username
       OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.settings IS DISTINCT FROM OLD.settings
       OR NEW.pinned_message_id IS DISTINCT FROM OLD.pinned_message_id
       OR NEW.is_encrypted IS DISTINCT FROM OLD.is_encrypted
     ) THEN
    RAISE EXCEPTION 'Only chat admins can change channel/group settings'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chats_protect_admin_fields ON public.chats;
CREATE TRIGGER chats_protect_admin_fields
  BEFORE UPDATE ON public.chats
  FOR EACH ROW EXECUTE FUNCTION public.chats_protect_admin_fields();

NOTIFY pgrst, 'reload schema';
