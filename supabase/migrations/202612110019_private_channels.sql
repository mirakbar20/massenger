-- ============================================================
-- 202612110019_private_channels.sql — Private (unlisted) channels
-- Idempotent migration. Apply manually (Supabase SQL Editor / CLI).
--
-- A private channel stays hidden from public discovery but remains
-- joinable through its UUID capability link (/channel/join/{id}),
-- even when it has no public username.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Privacy flag
-- ------------------------------------------------------------
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS is_private BOOLEAN;
UPDATE public.chats SET is_private = FALSE WHERE is_private IS NULL;
ALTER TABLE public.chats ALTER COLUMN is_private SET DEFAULT FALSE;
ALTER TABLE public.chats ALTER COLUMN is_private SET NOT NULL;

-- ------------------------------------------------------------
-- 2. set_channel_private: channel admins only
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_channel_private(
  p_chat_id UUID,
  p_private BOOLEAN
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_chat_id IS NULL THEN
    RAISE EXCEPTION 'Chat id is required';
  END IF;

  IF p_private IS NULL THEN
    RAISE EXCEPTION 'Private flag is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = p_chat_id
      AND c.type::text = 'channel'
  ) THEN
    RAISE EXCEPTION 'Channel not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.chat_participants cp
    WHERE cp.chat_id = p_chat_id
      AND cp.user_id = auth.uid()
      AND cp.role::text IN ('admin', 'owner')
  ) THEN
    RAISE EXCEPTION 'Only channel admins can change channel privacy'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.chats
  SET is_private = p_private,
      updated_at = timezone('utc'::text, now())
  WHERE id = p_chat_id
    AND type::text = 'channel';
END;
$$;

REVOKE ALL ON FUNCTION public.set_channel_private(UUID, BOOLEAN) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_channel_private(UUID, BOOLEAN) TO authenticated;

-- Members must not flip the flag with a direct PostgREST update.
CREATE OR REPLACE FUNCTION public.chats_protect_private_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.is_private IS DISTINCT FROM OLD.is_private
     AND NOT EXISTS (
       SELECT 1
       FROM public.chat_participants cp
       WHERE cp.chat_id = OLD.id
         AND cp.user_id = auth.uid()
         AND cp.role::text IN ('admin', 'owner')
     ) THEN
    RAISE EXCEPTION 'Only channel admins can change channel privacy'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chats_protect_private_flag ON public.chats;
CREATE TRIGGER chats_protect_private_flag
  BEFORE UPDATE OF is_private ON public.chats
  FOR EACH ROW
  EXECUTE FUNCTION public.chats_protect_private_flag();

-- ------------------------------------------------------------
-- 3. Public discovery RLS: private channels are member-only.
--    The membership policy (is_chat_member) stays untouched.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Public channels are discoverable" ON public.chats;
CREATE POLICY "Public channels are discoverable" ON public.chats
  FOR SELECT TO authenticated
  USING (
    type::text = 'channel'
    AND username IS NOT NULL
    AND COALESCE(is_private, false) = false
  );

-- ------------------------------------------------------------
-- 4. list_public_channels: exclude private channels
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_public_channels(p_search TEXT DEFAULT NULL)
RETURNS TABLE (
  id UUID,
  name TEXT,
  username TEXT,
  avatar_url TEXT,
  members_count BIGINT,
  is_member BOOLEAN,
  created_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    c.id,
    c.name,
    c.username,
    c.avatar_url,
    count(cp.user_id)::bigint AS members_count,
    EXISTS (
      SELECT 1
      FROM public.chat_participants me
      WHERE me.chat_id = c.id
        AND me.user_id = auth.uid()
    ) AS is_member,
    c.created_at
  FROM public.chats c
  LEFT JOIN public.chat_participants cp ON cp.chat_id = c.id
  WHERE c.type::text = 'channel'
    AND c.username IS NOT NULL
    AND COALESCE(c.is_private, false) = false
    AND (
      NULLIF(trim(COALESCE(p_search, '')), '') IS NULL
      OR c.name ILIKE '%' || trim(p_search) || '%'
      OR c.username ILIKE '%' || trim(p_search) || '%'
    )
  GROUP BY c.id, c.name, c.username, c.avatar_url, c.created_at
  ORDER BY count(cp.user_id) DESC, c.name ASC
  LIMIT 100;
$$;

REVOKE ALL ON FUNCTION public.list_public_channels(TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.list_public_channels(TEXT) TO authenticated;

-- ------------------------------------------------------------
-- 5. join_channel: public channels keep the old rule; private
--    channels are joinable by UUID even without a username.
--    DMs, groups and non-chat ids are rejected before insertion.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.join_channel(p_chat_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_chat_id IS NULL THEN
    RAISE EXCEPTION 'Chat id is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = p_chat_id
  ) THEN
    RAISE EXCEPTION 'Channel not found';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = p_chat_id
      AND c.type::text = 'channel'
  ) THEN
    RAISE EXCEPTION 'Not a channel';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = p_chat_id
      AND c.type::text = 'channel'
      AND (c.username IS NOT NULL OR COALESCE(c.is_private, false) = true)
  ) THEN
    RAISE EXCEPTION 'Channel is not joinable';
  END IF;

  INSERT INTO public.chat_participants (chat_id, user_id, role)
  VALUES (p_chat_id, auth.uid(), 'member')
  ON CONFLICT (chat_id, user_id) DO NOTHING;

  RETURN p_chat_id;
END;
$$;

REVOKE ALL ON FUNCTION public.join_channel(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_channel(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';

-- ============================================================
-- Verification (run manually after applying):
--   SELECT id, name, username, is_private FROM public.chats WHERE type::text = 'channel';
--   SELECT * FROM public.list_public_channels(NULL);
-- ============================================================
