-- ============================================================
-- 202612110014_channel_comments.sql — Channel post comments
-- Idempotent migration. Apply manually (Supabase SQL Editor / CLI).
--
-- Adds:
--   1. public.channel_comments (threaded comments under channel posts)
--   2. RLS: members read; members write their own comments on a post
--      from the same channel; author/channel-admin can moderate.
--   3. Immutable-field trigger so content/author/thread cannot be
--      silently re-parented by an UPDATE.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Table
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.channel_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id UUID NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  chat_id UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  author_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
  deleted_at TIMESTAMPTZ,
  CONSTRAINT channel_comments_content_length_check
    CHECK (char_length(content) BETWEEN 1 AND 2000)
);

CREATE INDEX IF NOT EXISTS channel_comments_message_created_idx
  ON public.channel_comments (message_id, created_at);

CREATE INDEX IF NOT EXISTS channel_comments_chat_created_idx
  ON public.channel_comments (chat_id, created_at);

ALTER TABLE public.channel_comments ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------
-- 2. Immutability guard
--    Authors/admins may soft-delete (deleted_at) and authors may
--    edit their own text, but a comment can never be moved to a
--    different message/chat/author.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.channel_comments_guard_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.message_id := OLD.message_id;
  NEW.chat_id := OLD.chat_id;
  NEW.author_id := OLD.author_id;
  NEW.created_at := OLD.created_at;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS channel_comments_guard_update ON public.channel_comments;
CREATE TRIGGER channel_comments_guard_update
  BEFORE UPDATE ON public.channel_comments
  FOR EACH ROW EXECUTE FUNCTION public.channel_comments_guard_update();

-- ------------------------------------------------------------
-- 3. RLS
--    SELECT: chat members only, soft-deleted rows are hidden.
--    INSERT: self as author, member of chat_id, and the parent
--            message must exist in the same channel chat.
--    UPDATE/DELETE: author or channel admin.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Channel comments are viewable by chat members" ON public.channel_comments;
CREATE POLICY "Channel comments are viewable by chat members" ON public.channel_comments
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND public.is_chat_member(chat_id, auth.uid())
  );

DROP POLICY IF EXISTS "Channel members can add comments" ON public.channel_comments;
CREATE POLICY "Channel members can add comments" ON public.channel_comments
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND public.is_chat_member(chat_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.messages m
      JOIN public.chats c ON c.id = m.chat_id
      WHERE m.id = channel_comments.message_id
        AND m.chat_id = channel_comments.chat_id
        AND m.deleted_at IS NULL
        AND c.type::text = 'channel'
    )
  );

DROP POLICY IF EXISTS "Comment author or channel admin can update" ON public.channel_comments;
CREATE POLICY "Comment author or channel admin can update" ON public.channel_comments
  FOR UPDATE TO authenticated
  USING (
    deleted_at IS NULL
    AND (
      author_id = auth.uid()
      OR public.is_chat_admin(chat_id, auth.uid())
    )
  )
  WITH CHECK (
    author_id = auth.uid()
    OR public.is_chat_admin(chat_id, auth.uid())
  );

DROP POLICY IF EXISTS "Comment author or channel admin can delete" ON public.channel_comments;
CREATE POLICY "Comment author or channel admin can delete" ON public.channel_comments
  FOR DELETE TO authenticated
  USING (
    author_id = auth.uid()
    OR public.is_chat_admin(chat_id, auth.uid())
  );

-- ============================================================
-- Verification (run manually after applying):
--   SELECT id, message_id, chat_id, author_id, content
--   FROM public.channel_comments ORDER BY created_at DESC LIMIT 20;
-- ============================================================

NOTIFY pgrst, 'reload schema';
