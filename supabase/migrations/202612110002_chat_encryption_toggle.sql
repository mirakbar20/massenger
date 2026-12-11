-- Toggle chat encryption (admin only) — 2026-12-11
CREATE OR REPLACE FUNCTION public.set_chat_encrypted(p_chat_id UUID, p_encrypted BOOLEAN)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_chat_admin(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only chat admins can change encryption';
  END IF;
  UPDATE public.chats SET is_encrypted = p_encrypted WHERE id = p_chat_id;
END;
$$;

REVOKE ALL ON FUNCTION public.set_chat_encrypted(UUID, BOOLEAN) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_encrypted(UUID, BOOLEAN) TO authenticated;

NOTIFY pgrst, 'reload schema';
