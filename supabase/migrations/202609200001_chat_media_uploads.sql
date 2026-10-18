-- Chat attachments: images, stickers, voice messages and files.
-- This migration is intentionally standalone so it can repair older projects
-- where the original stability migration was never applied.

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS type TEXT DEFAULT 'text',
  ADD COLUMN IF NOT EXISTS metadata JSONB DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS reactions JSONB DEFAULT '{}'::jsonb;

INSERT INTO storage.buckets (id, name, public)
VALUES ('chat-media', 'chat-media', true)
ON CONFLICT (id) DO UPDATE SET public = true;

DROP POLICY IF EXISTS "chat media upload own folder" ON storage.objects;
CREATE POLICY "chat media upload own folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS "chat media read authenticated" ON storage.objects;
CREATE POLICY "chat media read authenticated" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'chat-media');

DROP POLICY IF EXISTS "chat media update own objects" ON storage.objects;
CREATE POLICY "chat media update own objects" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id = 'chat-media' AND owner = auth.uid());

DROP POLICY IF EXISTS "chat media delete own objects" ON storage.objects;
CREATE POLICY "chat media delete own objects" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id = 'chat-media' AND owner = auth.uid());
