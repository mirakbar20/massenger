-- ============================================================
-- 202612120009_storage_bucket_limits.sql
-- Server-side object-size limits. The client also caps uploads, but a
-- direct Storage API call must not be able to bypass that cap.
-- ============================================================

UPDATE storage.buckets
SET file_size_limit = 50 * 1024 * 1024
WHERE id = 'chat-media';

UPDATE storage.buckets
SET file_size_limit = 10 * 1024 * 1024
WHERE id IN ('avatars', 'covers');

UPDATE storage.buckets
SET file_size_limit = 50 * 1024 * 1024
WHERE id = 'project-files';

NOTIFY pgrst, 'reload schema';
