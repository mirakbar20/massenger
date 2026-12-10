-- ============================================================
-- Private chat-media — 2026-12-09
--
-- Makes the chat-media bucket private and scopes object reads to actual
-- chat members. Objects keep their existing paths; access is granted through
-- a mapping table (an object may be referenced by several chats after a
-- forward-by-reference).
--
-- Client flow:
--   1. upload to  <userId>/<file>  (existing path scheme)
--   2. call register_chat_media(path, chatId)
--   3. render via storage.createSignedUrl(path)
-- ============================================================

UPDATE storage.buckets SET public = false WHERE id = 'chat-media';

CREATE TABLE IF NOT EXISTS public.chat_media_access (
  object_path TEXT NOT NULL,
  chat_id UUID NOT NULL REFERENCES public.chats(id) ON DELETE CASCADE,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (object_path, chat_id)
);

CREATE INDEX IF NOT EXISTS chat_media_access_path_idx
  ON public.chat_media_access (object_path);
CREATE INDEX IF NOT EXISTS chat_media_access_chat_idx
  ON public.chat_media_access (chat_id);

ALTER TABLE public.chat_media_access ENABLE ROW LEVEL SECURITY;

-- Insert trigger-free write path: token is passed to the RPC by the client
-- after upload, so no chat_participants self-insert is possible here.
DROP POLICY IF EXISTS "chat media access owner rows" ON public.chat_media_access;
REVOKE ALL ON public.chat_media_access FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.register_chat_media(
  p_object_path TEXT,
  p_chat_id UUID
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_object_path IS NULL OR p_object_path = '' THEN
    RAISE EXCEPTION 'Object path is required';
  END IF;
  -- Own uploads, or an object the caller can already see (forward by
  -- reference). This blocks registering arbitrary unknown paths.
  IF p_object_path !~ ('^' || auth.uid()::text || '/')
     AND NOT EXISTS (
       SELECT 1
       FROM public.chat_media_access m
       WHERE m.object_path = p_object_path
         AND public.is_chat_member(m.chat_id, auth.uid())
     ) THEN
    RAISE EXCEPTION 'Object is not accessible to the caller';
  END IF;
  IF NOT public.is_chat_member(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;

  INSERT INTO public.chat_media_access (object_path, chat_id, created_by)
  VALUES (p_object_path, p_chat_id, auth.uid())
  ON CONFLICT (object_path, chat_id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.register_chat_media(TEXT, UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.register_chat_media(TEXT, UUID) TO authenticated;

-- Storage RLS runs as the caller, and callers have no direct grant on
-- chat_media_access. A SECURITY DEFINER helper performs the membership check.
CREATE OR REPLACE FUNCTION public.can_read_chat_media(p_object_path TEXT)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.chat_media_access m
    WHERE m.object_path = p_object_path
      AND public.is_chat_member(m.chat_id, auth.uid())
  )
$$;

REVOKE ALL ON FUNCTION public.can_read_chat_media(TEXT) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_read_chat_media(TEXT) TO authenticated;

-- Storage RLS: an object is readable only by members of a chat that
-- references it.
DROP POLICY IF EXISTS "chat media read" ON storage.objects;
CREATE POLICY "chat media read" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND public.can_read_chat_media(name)
  );

-- Backfill mappings for attachments already stored in messages.
INSERT INTO public.chat_media_access (object_path, chat_id)
SELECT DISTINCT
  split_part(
    substring(m.content FROM '/chat-media/([^?]+)'),
    '?', 1
  ) AS object_path,
  m.chat_id
FROM public.messages m
WHERE m.content LIKE '%/chat-media/%'
  AND m.content LIKE '%/object/%'
  AND m.deleted_at IS NULL
  AND split_part(substring(m.content FROM '/chat-media/([^?]+)'), '?', 1) <> ''
ON CONFLICT (object_path, chat_id) DO NOTHING;

NOTIFY pgrst, 'reload schema';

-- Verification:
--   select public from storage.buckets where id = 'chat-media';           -- false
--   select count(*) from public.chat_media_access;                        -- > 0
--   select policyname from pg_policies
--    where schemaname='storage' and tablename='objects'
--      and policyname = 'chat media read';
