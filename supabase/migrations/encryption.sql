-- ============================================================
-- Migration: E2E Encryption Support
-- ============================================================

-- 1. Add public_key column to profiles for E2E encryption
ALTER TABLE public.profiles
ADD COLUMN IF NOT EXISTS public_key TEXT;

-- 2. Add encrypted_session_key to chat_participants for group chats
ALTER TABLE public.chat_participants
ADD COLUMN IF NOT EXISTS encrypted_session_key TEXT;

-- 3. Add is_encrypted column to chats
ALTER TABLE public.chats
ADD COLUMN IF NOT EXISTS is_encrypted BOOLEAN DEFAULT false;

-- 4. Add encryption metadata to messages
ALTER TABLE public.messages
ADD COLUMN IF NOT EXISTS is_encrypted BOOLEAN DEFAULT false,
ADD COLUMN IF NOT EXISTS encryption_metadata JSONB;

-- 5. Create index for public key lookups
CREATE INDEX IF NOT EXISTS idx_profiles_public_key ON public.profiles(public_key);

-- 6. Update RLS policies for encryption fields
-- Users can read public keys of anyone (needed for key exchange)
-- This is already covered by "Profiles are viewable by everyone"

-- Users can update their own public key
-- This is already covered by "Users can update own profile"
