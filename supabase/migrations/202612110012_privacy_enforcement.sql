-- ============================================================
-- Privacy enforcement for DMs, group invites and calls — 2026-12-11
-- Values: 'all' (default), 'contacts', 'none'. Contacts are rows in
-- public.contacts where user_id = target and contact_id = auth.uid().
-- ============================================================
CREATE OR REPLACE FUNCTION public.user_allows_privacy(p_target UUID, p_setting TEXT)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mode TEXT;
BEGIN
  IF p_target IS NULL OR auth.uid() IS NULL THEN RETURN false; END IF;
  SELECT COALESCE(p.privacy_settings->>p_setting, 'all') INTO v_mode
  FROM public.profiles p WHERE p.id = p_target;
  IF v_mode IS NULL THEN v_mode := 'all'; END IF;
  IF v_mode IN ('none', 'nobody') THEN RETURN false; END IF;
  IF v_mode = 'contacts' THEN
    RETURN EXISTS (
      SELECT 1 FROM public.contacts c
      WHERE c.user_id = p_target AND c.contact_id = auth.uid()
    );
  END IF;
  RETURN true;
END;
$$;

-- DM creation respects the recipient's whoCanMessage.
CREATE OR REPLACE FUNCTION public.create_dm_chat(p_chat_id uuid, p_recipient_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_existing_chat_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_recipient_id IS NULL OR p_recipient_id = auth.uid() THEN
    RAISE EXCEPTION 'Invalid recipient';
  END IF;
  IF NOT public.user_allows_privacy(p_recipient_id, 'whoCanMessage') THEN
    RAISE EXCEPTION 'Recipient does not accept messages';
  END IF;

  PERFORM pg_advisory_xact_lock(
    hashtextextended(
      least(auth.uid()::text, p_recipient_id::text)
        || '>' || greatest(auth.uid()::text, p_recipient_id::text),
      0
    )
  );

  SELECT c.id
    INTO v_existing_chat_id
  FROM public.chats c
  JOIN public.chat_participants me ON me.chat_id = c.id AND me.user_id = auth.uid()
  JOIN public.chat_participants them ON them.chat_id = c.id AND them.user_id = p_recipient_id
  WHERE c.type = 'dm'
    AND (SELECT count(*) FROM public.chat_participants cp WHERE cp.chat_id = c.id) = 2
  ORDER BY coalesce(
    (SELECT max(m.created_at) FROM public.messages m WHERE m.chat_id = c.id),
    c.updated_at,
    c.created_at
  ) DESC
  LIMIT 1;

  IF v_existing_chat_id IS NOT NULL THEN
    RETURN v_existing_chat_id;
  END IF;

  INSERT INTO public.chats (id, type) VALUES (p_chat_id, 'dm');
  INSERT INTO public.chat_participants (chat_id, user_id)
  VALUES (p_chat_id, auth.uid()), (p_chat_id, p_recipient_id);

  RETURN p_chat_id;
END;
$function$;

-- Group creation respects every invitee's groupInvites setting.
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

  IF EXISTS (
    SELECT 1
    FROM unnest(COALESCE(p_member_ids, '{}'::uuid[])) AS member_id
    WHERE member_id <> auth.uid()
      AND NOT public.user_allows_privacy(member_id, 'groupInvites')
  ) THEN
    RAISE EXCEPTION 'One of the selected users does not accept group invites';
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

-- Calls in a DM respect whoCanCall for the other participant.
CREATE OR REPLACE FUNCTION public.enforce_call_privacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_other UUID;
BEGIN
  IF NEW.chat_id IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.chats WHERE id = NEW.chat_id AND type = 'dm') THEN
    SELECT cp.user_id INTO v_other
    FROM public.chat_participants cp
    WHERE cp.chat_id = NEW.chat_id AND cp.user_id <> COALESCE(NEW.caller_id, auth.uid())
    LIMIT 1;
    IF v_other IS NOT NULL AND NOT public.user_allows_privacy(v_other, 'whoCanCall') THEN
      RAISE EXCEPTION 'User does not accept calls';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS enforce_call_privacy ON public.calls;
CREATE TRIGGER enforce_call_privacy
  BEFORE INSERT ON public.calls
  FOR EACH ROW EXECUTE FUNCTION public.enforce_call_privacy();

NOTIFY pgrst, 'reload schema';
