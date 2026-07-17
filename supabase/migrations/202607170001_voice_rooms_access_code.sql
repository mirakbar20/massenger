-- Add access code to voice_rooms for private room access
ALTER TABLE public.voice_rooms 
  ADD COLUMN IF NOT EXISTS access_code TEXT DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS is_private BOOLEAN DEFAULT FALSE;

-- Update RLS: allow reading public rooms for all, private rooms only if you know the code (checked on app level)
-- The actual code check happens in the app before connecting to LiveKit
