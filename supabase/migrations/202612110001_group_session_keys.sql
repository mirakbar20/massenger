-- ============================================================
-- Group E2EE key distribution — 2026-12-11
-- Members may set a wrapped session key for another participant so group
-- key initialization works under RLS. Keys are encrypted; the RPC cannot
-- expose plaintext.
-- ============================================================
CREATE OR REPLACE FUNCTION public.set_group_session_key(
  p_chat_id UUID,
  p_user_id UUID,
  p_key TEXT
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_chat_member(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;
  IF p_key IS NULL OR length(p_key) > 8000 THEN
    RAISE EXCEPTION 'Invalid session key';
  END IF;
  UPDATE public.chat_participants
  SET encrypted_session_key = p_key
  WHERE chat_id = p_chat_id AND user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_group_session_key(UUID, UUID, TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_group_session_key(UUID, UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
