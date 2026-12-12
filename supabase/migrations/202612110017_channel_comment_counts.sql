-- ============================================================
-- 202612110017_channel_comment_counts.sql — Channel comment counts
-- Idempotent migration. Apply manually (Supabase SQL Editor / CLI).
--
-- Adds:
--   1. public.get_channel_comment_counts(p_chat_id UUID): one row per
--      commented message with the number of non-deleted comments.
--      SECURITY DEFINER because RLS on channel_comments only exposes
--      rows of chats the caller already belongs to; the function
--      enforces the same membership guard explicitly.
--   2. REPLICA IDENTITY FULL on channel_comments so filtered realtime
--      UPDATE/DELETE events carry message_id/chat_id instead of only
--      the primary key. Client subscriptions filter by chat_id.
-- ============================================================

ALTER TABLE public.channel_comments REPLICA IDENTITY FULL;

-- Supports the grouped count without scanning the whole chat history.
CREATE INDEX IF NOT EXISTS channel_comments_chat_message_live_idx
  ON public.channel_comments (chat_id, message_id)
  WHERE deleted_at IS NULL;

CREATE OR REPLACE FUNCTION public.get_channel_comment_counts(p_chat_id UUID)
RETURNS TABLE (message_id UUID, comment_count BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_chat_member(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'not a chat member' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT cc.message_id, COUNT(*)::bigint AS comment_count
  FROM public.channel_comments cc
  WHERE cc.chat_id = p_chat_id
    AND cc.deleted_at IS NULL
  GROUP BY cc.message_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_channel_comment_counts(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_channel_comment_counts(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
