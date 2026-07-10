-- ============================================================
-- Supabase Migration: Profile Hub & Rich Presence
-- ============================================================

ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS cover_url TEXT,
ADD COLUMN IF NOT EXISTS bio TEXT,
ADD COLUMN IF NOT EXISTS rich_status JSONB DEFAULT NULL,
ADD COLUMN IF NOT EXISTS privacy_settings JSONB DEFAULT '{"lastSeen": "all", "groupInvites": "all", "readReceipts": true}'::jsonb;
