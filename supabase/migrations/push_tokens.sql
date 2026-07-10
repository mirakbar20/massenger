-- ============================================================
-- Migration: Push Tokens Table
-- ============================================================

-- 1. Create push_tokens table
CREATE TABLE IF NOT EXISTS public.push_tokens (
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  token TEXT NOT NULL,
  platform TEXT DEFAULT 'expo', -- 'expo' | 'ios' | 'android'
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  PRIMARY KEY (user_id, token)
);

-- 2. Enable RLS
ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

-- 3. RLS Policies
-- Users can view their own push tokens
CREATE POLICY "Users can view their push tokens" ON public.push_tokens
  FOR SELECT USING (auth.uid() = user_id);

-- Users can insert their own push tokens
CREATE POLICY "Users can insert their push tokens" ON public.push_tokens
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Users can update their own push tokens
CREATE POLICY "Users can update their push tokens" ON public.push_tokens
  FOR UPDATE USING (auth.uid() = user_id);

-- Users can delete their own push tokens
CREATE POLICY "Users can delete their push tokens" ON public.push_tokens
  FOR DELETE USING (auth.uid() = user_id);

-- 4. Create index for faster lookups
CREATE INDEX IF NOT EXISTS idx_push_tokens_user_id ON public.push_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_push_tokens_is_active ON public.push_tokens(is_active);

-- 5. Function to clean up old inactive tokens (older than 30 days)
CREATE OR REPLACE FUNCTION cleanup_old_push_tokens()
RETURNS void AS $$
BEGIN
  DELETE FROM public.push_tokens
  WHERE is_active = false
  AND updated_at < now() - INTERVAL '30 days';
END;
$$ LANGUAGE plpgsql;

-- 6. Create function to send push notification
CREATE OR REPLACE FUNCTION notify_chat_participants(
  p_chat_id UUID,
  p_sender_id UUID,
  p_message_text TEXT
)
RETURNS void AS $$
DECLARE
  v_participant RECORD;
  v_sender_name TEXT;
  v_token RECORD;
BEGIN
  -- Get sender name
  SELECT username INTO v_sender_name
  FROM public.profiles
  WHERE id = p_sender_id;

  -- Loop through chat participants (except sender)
  FOR v_participant IN
    SELECT cp.user_id
    FROM public.chat_participants cp
    WHERE cp.chat_id = p_chat_id
    AND cp.user_id != p_sender_id
  LOOP
    -- Get push tokens for this participant
    FOR v_token IN
      SELECT token, platform
      FROM public.push_tokens
      WHERE user_id = v_participant.user_id
      AND is_active = true
    LOOP
      -- In production, this would call an external push service
      -- For now, we just log it
      RAISE NOTICE 'Would send push to %: % - %', v_token.platform, v_token.token, p_message_text;
    END LOOP;
  END LOOP;
END;
$$ LANGUAGE plpgsql;
