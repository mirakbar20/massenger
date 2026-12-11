CREATE OR REPLACE FUNCTION public.update_channel(
  p_chat_id UUID,
  p_name TEXT,
  p_username TEXT,
  p_description TEXT,
  p_avatar_url TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_username    TEXT;
  v_description TEXT;
  v_avatar_url  TEXT;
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
    RAISE EXCEPTION 'Only channel admins can update the channel'
      USING ERRCODE = '42501';
  END IF;

  IF NULLIF(trim(COALESCE(p_name, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Channel name is required';
  END IF;

  IF char_length(trim(p_name)) > 80 THEN
    RAISE EXCEPTION 'Channel name must be 1-80 characters';
  END IF;

  v_username := lower(trim(COALESCE(p_username, '')));
  v_username := ltrim(v_username, '@');
  IF v_username = '' THEN
    v_username := NULL;
  ELSIF v_username !~ '^[a-z0-9_]{3,32}$' THEN
    RAISE EXCEPTION 'Channel username must be 3-32 characters: a-z, 0-9, _';
  END IF;

  v_description := NULLIF(trim(COALESCE(p_description, '')), '');
  IF char_length(COALESCE(v_description, '')) > 500 THEN
    RAISE EXCEPTION 'Channel description must be at most 500 characters';
  END IF;

  v_avatar_url := NULLIF(trim(COALESCE(p_avatar_url, '')), '');
  IF v_avatar_url IS NOT NULL
     AND v_avatar_url !~* '^https?://[^\s]+$' THEN
    RAISE EXCEPTION 'Channel avatar URL must start with http:// or https://';
  END IF;

  UPDATE public.chats
  SET name        = trim(p_name),
      username    = v_username,
      description = v_description,
      avatar_url  = v_avatar_url,
      updated_at  = timezone('utc'::text, now())
  WHERE id = p_chat_id
    AND type::text = 'channel';
END;
$$;

REVOKE ALL ON FUNCTION public.update_channel(UUID, TEXT, TEXT, TEXT, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.update_channel(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.leave_channel(p_chat_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_chat_id IS NULL THEN
    RAISE EXCEPTION 'Chat id is required';
  END IF;

  SELECT cp.role::text
    INTO v_role
  FROM public.chat_participants cp
  JOIN public.chats c ON c.id = cp.chat_id
  WHERE cp.chat_id = p_chat_id
    AND cp.user_id = auth.uid()
    AND c.type::text = 'channel';

  IF v_role IS NULL THEN
    RAISE EXCEPTION 'Channel not found or you are not a subscriber';
  END IF;

  IF v_role IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Channel admins cannot leave. Delete the channel or transfer admin rights first.'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.chat_participants
  WHERE chat_id = p_chat_id
    AND user_id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.leave_channel(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.leave_channel(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.remove_channel_member(
  p_chat_id UUID,
  p_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role TEXT;
  v_target_role TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_chat_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'Chat id and user id are required';
  END IF;

  SELECT cp.role::text
    INTO v_caller_role
  FROM public.chat_participants cp
  JOIN public.chats c ON c.id = cp.chat_id
  WHERE cp.chat_id = p_chat_id
    AND cp.user_id = auth.uid()
    AND c.type::text = 'channel';

  IF v_caller_role IS NULL
     OR v_caller_role NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only channel admins can remove subscribers'
      USING ERRCODE = '42501';
  END IF;

  SELECT cp.role::text
    INTO v_target_role
  FROM public.chat_participants cp
  WHERE cp.chat_id = p_chat_id
    AND cp.user_id = p_user_id;

  IF v_target_role IS NULL THEN
    RAISE EXCEPTION 'Subscriber not found';
  END IF;

  IF v_target_role IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Channel admins cannot be removed';
  END IF;

  DELETE FROM public.chat_participants
  WHERE chat_id = p_chat_id
    AND user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.remove_channel_member(UUID, UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.remove_channel_member(UUID, UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_channel(p_chat_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role  TEXT;
  v_found BOOLEAN := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_chat_id IS NULL THEN
    RAISE EXCEPTION 'Chat id is required';
  END IF;

  SELECT cp.role::text
    INTO v_role
  FROM public.chats c
  LEFT JOIN public.chat_participants cp
    ON cp.chat_id = c.id
   AND cp.user_id = auth.uid()
  WHERE c.id = p_chat_id
    AND c.type::text = 'channel';

  v_found := FOUND;

  IF NOT v_found THEN
    RAISE EXCEPTION 'Channel not found';
  END IF;

  IF v_role IS NULL
     OR v_role NOT IN ('admin', 'owner') THEN
    RAISE EXCEPTION 'Only channel admins can delete the channel'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.chats
  WHERE id = p_chat_id
    AND type::text = 'channel';
END;
$$;

REVOKE ALL ON FUNCTION public.delete_channel(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.delete_channel(UUID) TO authenticated;
