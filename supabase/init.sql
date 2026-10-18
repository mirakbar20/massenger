-- ============================================================
-- MASTER SUPABASE SCHEMA (INIT.SQL)
-- Execute this file in Supabase SQL Editor to set up the database
-- ============================================================

-- Drop existing tables if they exist (to start fresh)
DROP TABLE IF EXISTS public.messages CASCADE;
DROP TABLE IF EXISTS public.chat_participants CASCADE;
DROP TABLE IF EXISTS public.chats CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;
DROP TYPE IF EXISTS public.chat_type CASCADE;
DROP TYPE IF EXISTS public.participant_role CASCADE;

-- ============================================================
-- 1. TYPES
-- ============================================================
CREATE TYPE chat_type AS ENUM ('dm', 'group');
CREATE TYPE participant_role AS ENUM ('member', 'admin');

-- ============================================================
-- 2. PROFILES
-- ============================================================
CREATE TABLE public.profiles (
  id UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT,
  avatar_url TEXT,
  phone TEXT,
  birthday TEXT,
  status TEXT DEFAULT 'offline',
  is_premium BOOLEAN DEFAULT false,
  is_bot BOOLEAN DEFAULT false,
  ui_preferences JSONB DEFAULT '{}'::jsonb,
  -- Profile Hub fields
  cover_url TEXT,
  bio TEXT,
  rich_status JSONB,
  privacy_settings JSONB DEFAULT '{"lastSeen": "all", "groupInvites": "all", "readReceipts": true}'::jsonb,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- Handle automatic profile creation on user signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, avatar_url)
  VALUES (
    new.id,
    COALESCE(new.raw_user_meta_data->>'username', split_part(new.email, '@', 1)),
    COALESCE(new.raw_user_meta_data->>'avatar_url', '')
  );
  RETURN new;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- 3. CHATS
-- ============================================================
CREATE TABLE public.chats (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  type chat_type NOT NULL DEFAULT 'dm',
  name TEXT, 
  avatar_url TEXT,
  username TEXT UNIQUE, -- for global search
  description TEXT,
  settings JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ============================================================
-- 4. CHAT PARTICIPANTS
-- ============================================================
CREATE TABLE public.chat_participants (
  chat_id UUID REFERENCES public.chats(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  role participant_role NOT NULL DEFAULT 'member',
  is_muted BOOLEAN NOT NULL DEFAULT false,
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  PRIMARY KEY (chat_id, user_id)
);

-- ============================================================
-- 5. MESSAGES
-- ============================================================
CREATE TABLE public.messages (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  chat_id UUID REFERENCES public.chats(id) ON DELETE CASCADE NOT NULL,
  sender_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  content TEXT,
  type TEXT DEFAULT 'text', -- 'text', 'image', 'video', 'voice', 'file', 'gif'
  status TEXT DEFAULT 'sent',
  metadata JSONB DEFAULT '{}'::jsonb,
  unlock_at TIMESTAMP WITH TIME ZONE,
  is_locked BOOLEAN DEFAULT false,
  reactions JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- ============================================================
-- 6. REALTIME
-- ============================================================
ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
ALTER PUBLICATION supabase_realtime ADD TABLE public.chats;
ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_participants;
ALTER PUBLICATION supabase_realtime ADD TABLE public.profiles;

-- ============================================================
-- 7. ROW LEVEL SECURITY (RLS)
-- Enable RLS here; the actual hardened policies live in
-- migrations/202607210001_fix_core_rls.sql. Run that migration
-- immediately after this file on a fresh setup.
--
-- WARNING: do NOT add "USING (true)" ALL policies here. That lets any
-- authenticated user read and modify every other user's chats and
-- messages. Until the migration is applied the tables are locked down
-- (RLS on, no permissive policy = deny), which is the safe default.
-- ============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

-- >>> Next: run migrations/202607210001_fix_core_rls.sql <<<
