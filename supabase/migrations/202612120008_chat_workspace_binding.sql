-- ============================================================
-- 202612120008_chat_workspace_binding.sql
-- Bind a chat to a workspace only after the caller proves both chat-admin
-- and workspace-admin rights. The client cannot self-attribute uploads.
-- ============================================================

CREATE OR REPLACE FUNCTION public.set_chat_workspace(
  p_chat_id UUID,
  p_workspace_id UUID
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
  IF p_chat_id IS NULL OR p_workspace_id IS NULL THEN
    RAISE EXCEPTION 'Chat and workspace are required';
  END IF;
  IF NOT public.is_chat_admin(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only chat admins can bind a chat to a workspace'
      USING ERRCODE = '42501';
  END IF;
  IF NOT public.is_workspace_admin(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only workspace admins can bind a chat'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.chats
  SET workspace_id = p_workspace_id
  WHERE id = p_chat_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chat does not exist';
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.set_chat_workspace(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_chat_workspace(UUID, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
