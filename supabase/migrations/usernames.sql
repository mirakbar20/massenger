-- ============================================================
-- Migration: Universal @usernames for profiles and chats
-- ============================================================

-- 1. Ensure username is unique and not null on profiles
-- NOTE: If you have existing profiles with NULL username,
-- run this first: UPDATE public.profiles SET username = id::text WHERE username IS NULL;
DO $$
BEGIN
  -- Add UNIQUE constraint if it doesn't exist
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'profiles_username_unique'
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT profiles_username_unique UNIQUE (username);
  END IF;
END $$;

-- 2. Add optional username for groups/chats (for searching groups by @handle)
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS username TEXT;

-- Add unique constraint for chat usernames (only non-null values)
CREATE UNIQUE INDEX IF NOT EXISTS chats_username_unique 
  ON public.chats (username) WHERE username IS NOT NULL;
