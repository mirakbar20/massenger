-- ============================================================
-- 202612110008_channels.sql — Channels MVP
-- Idempotent migration. Apply manually (Supabase SQL Editor / CLI).
--
-- Adds:
--   1. chats.type = 'channel' support (enum and text deployments)
--   2. create_channel / join_channel / list_public_channels RPCs
--   3. authenticated discovery SELECT policy for public channels
--   4. BEFORE INSERT guard enforcing settings.onlyAdminsCanSend
--      (covers channels and groups)
-- ============================================================

-- ------------------------------------------------------------
-- 1. Allow chats.type = 'channel'
--    init.sql created chat_type ENUM ('dm','group'); some manual
--    deployments use TEXT with a CHECK constraint. Handle both.
--    NOTE: the new enum value is not referenced by enum literals in
--    this migration transaction (only via type::text), so it is safe
--    to run inside the migration transaction on PostgreSQL 12+.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_type_schema TEXT;
  v_type_name   TEXT;
  v_type_kind   "char";
  v_constraint  RECORD;
BEGIN
  SELECT tn.nspname, t.typname, t.typtype
    INTO v_type_schema, v_type_name, v_type_kind
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_type t ON t.oid = a.atttypid
  JOIN pg_namespace tn ON tn.oid = t.typnamespace
  WHERE n.nspname = 'public'
    AND c.relname = 'chats'
    AND a.attname = 'type'
    AND NOT a.attisdropped;

  IF v_type_name IS NULL THEN
    RAISE EXCEPTION 'public.chats.type does not exist';
  END IF;

  IF v_type_kind = 'e' THEN
    EXECUTE format(
      'ALTER TYPE %I.%I ADD VALUE IF NOT EXISTS %L',
      v_type_schema, v_type_name, 'channel'
    );
  ELSE
    -- TEXT/VARCHAR deployment: relax CHECK constraints that enumerate
    -- the old chat types, then install a channel-aware constraint.
    FOR v_constraint IN
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'public.chats'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) ILIKE '%type%'
        AND pg_get_constraintdef(oid) ILIKE '%group%'
        AND pg_get_constraintdef(oid) NOT ILIKE '%channel%'
    LOOP
      EXECUTE format('ALTER TABLE public.chats DROP CONSTRAINT %I', v_constraint.conname);
    END LOOP;

    ALTER TABLE public.chats DROP CONSTRAINT IF EXISTS chats_type_check;
    ALTER TABLE public.chats ADD CONSTRAINT chats_type_check
      CHECK (type::text IN ('dm', 'group', 'channel', 'server_channel'));
  END IF;
END;
$$;

-- Discovery lookup is by type + public username.
CREATE INDEX IF NOT EXISTS chats_channel_discovery_idx
  ON public.chats (type, created_at DESC)
  WHERE username IS NOT NULL;

-- ------------------------------------------------------------
-- 2. Public channel discovery RLS
--    Keeps the existing member policy untouched; this additional
--    permissive SELECT policy only exposes public channel rows.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Public channels are discoverable" ON public.chats;
CREATE POLICY "Public channels are discoverable" ON public.chats
  FOR SELECT TO authenticated
  USING (type::text = 'channel' AND username IS NOT NULL);

-- ------------------------------------------------------------
-- 3. create_channel: chat + creator admin + settings atomically
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_channel(
  p_chat_id UUID,
  p_name TEXT,
  p_username TEXT,
  p_avatar_url TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_chat_id IS NULL THEN
    RAISE EXCEPTION 'Chat id is required';
  END IF;

  IF NULLIF(trim(p_name), '') IS NULL THEN
    RAISE EXCEPTION 'Channel name is required';
  END IF;

  IF char_length(trim(p_name)) > 80 THEN
    RAISE EXCEPTION 'Channel name is too long';
  END IF;

  v_username := lower(trim(COALESCE(p_username, '')));
  v_username := ltrim(v_username, '@');

  IF v_username !~ '^[a-z0-9_]{3,32}$' THEN
    RAISE EXCEPTION 'Channel username must be 3-32 characters: a-z, 0-9, _';
  END IF;

  INSERT INTO public.chats (id, type, name, username, avatar_url, settings)
  VALUES (
    p_chat_id,
    'channel',
    trim(p_name),
    v_username,
    NULLIF(trim(COALESCE(p_avatar_url, '')), ''),
    jsonb_build_object('onlyAdminsCanSend', true)
  );

  INSERT INTO public.chat_participants (chat_id, user_id, role)
  VALUES (p_chat_id, auth.uid(), 'admin');

  RETURN p_chat_id;
END;
$$;

REVOKE ALL ON FUNCTION public.create_channel(UUID, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.create_channel(UUID, TEXT, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------
-- 4. join_channel: idempotent public-channel join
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

  -- Only public channels (username set) can be joined by UUID.
  IF NOT EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = p_chat_id
      AND c.type::text = 'channel'
      AND c.username IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Channel not found';
  END IF;

  INSERT INTO public.chat_participants (chat_id, user_id, role)
  VALUES (p_chat_id, auth.uid(), 'member')
  ON CONFLICT (chat_id, user_id) DO NOTHING;

  RETURN p_chat_id;
END;
$$;

REVOKE ALL ON FUNCTION public.join_channel(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.join_channel(UUID) TO authenticated;

-- ------------------------------------------------------------
-- 5. Discovery feed with member counts and membership flag.
--    chat_participants RLS only exposes rows of joined chats, so
--    counting members for other channels needs a DEFINER RPC.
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
-- 6. Send permission guard
--    When chats.settings->>'onlyAdminsCanSend' = 'true', only a
--    chat admin may insert a message. Applies to channels and
--    groups, while DMs and unrestricted groups are untouched.
--    Service-role inserts (no auth.uid()) stay allowed.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_chat_send_permissions()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.chats c
    WHERE c.id = NEW.chat_id
      AND lower(COALESCE(c.settings->>'onlyAdminsCanSend', 'false')) = 'true'
  ) THEN
    SELECT cp.role::text
      INTO v_role
    FROM public.chat_participants cp
    WHERE cp.chat_id = NEW.chat_id
      AND cp.user_id = NEW.sender_id;

    IF v_role IS DISTINCT FROM 'admin' THEN
      RAISE EXCEPTION 'Only chat admins can send messages in this chat'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_chat_send_permissions ON public.messages;
CREATE TRIGGER enforce_chat_send_permissions
  BEFORE INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_chat_send_permissions();

-- ============================================================
-- Verification (run manually after applying):
--   SELECT id, type, name, username FROM public.chats WHERE type::text = 'channel';
--   SELECT * FROM public.list_public_channels(NULL);
-- ============================================================
