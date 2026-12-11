-- Message context around a search hit — 2026-12-11
CREATE OR REPLACE FUNCTION public.get_message_context(
  p_message_id UUID,
  p_before INTEGER DEFAULT 20,
  p_after INTEGER DEFAULT 20
)
RETURNS SETOF public.messages
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_message public.messages%ROWTYPE;
  v_before INTEGER := GREATEST(0, LEAST(COALESCE(p_before, 20), 50));
  v_after INTEGER := GREATEST(0, LEAST(COALESCE(p_after, 20), 50));
BEGIN
  SELECT * INTO v_message FROM public.messages WHERE id = p_message_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF auth.uid() IS NULL OR NOT public.is_chat_member(v_message.chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;

  RETURN QUERY
  SELECT * FROM (
    SELECT m.*
    FROM public.messages m
    WHERE m.chat_id = v_message.chat_id
      AND m.deleted_at IS NULL
      AND m.created_at <= v_message.created_at
    ORDER BY m.created_at DESC
    LIMIT v_before + 1
  ) before_rows
  UNION ALL
  SELECT * FROM (
    SELECT m.*
    FROM public.messages m
    WHERE m.chat_id = v_message.chat_id
      AND m.deleted_at IS NULL
      AND m.created_at > v_message.created_at
    ORDER BY m.created_at ASC
    LIMIT v_after
  ) after_rows
  ORDER BY created_at ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_message_context(UUID, INTEGER, INTEGER) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_message_context(UUID, INTEGER, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
