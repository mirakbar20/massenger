-- ============================================================
-- Migration: Calls Table for Video/Voice Calls
-- ============================================================

-- 1. Create calls table
CREATE TABLE IF NOT EXISTS public.calls (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  chat_id UUID REFERENCES public.chats(id) ON DELETE CASCADE,
  caller_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  type TEXT NOT NULL DEFAULT 'video', -- 'video' | 'voice'
  status TEXT NOT NULL DEFAULT 'ringing', -- 'ringing' | 'active' | 'ended' | 'missed' | 'rejected'
  room_name TEXT, -- LiveKit room name
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration INTEGER DEFAULT 0, -- seconds
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 2. Create call_participants table for multi-participant calls
CREATE TABLE IF NOT EXISTS public.call_participants (
  call_id UUID REFERENCES public.calls(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  joined_at TIMESTAMPTZ DEFAULT now(),
  left_at TIMESTAMPTZ,
  is_muted BOOLEAN DEFAULT false,
  is_video_enabled BOOLEAN DEFAULT true,
  PRIMARY KEY (call_id, user_id)
);

-- 3. Enable RLS
ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;

-- 4. RLS Policies for calls
-- Users can view calls they are part of
CREATE POLICY "Users can view their calls" ON public.calls
  FOR SELECT USING (
    caller_id = auth.uid() OR
    EXISTS (
      SELECT 1 FROM public.call_participants
      WHERE call_participants.call_id = calls.id
      AND call_participants.user_id = auth.uid()
    ) OR
    EXISTS (
      SELECT 1 FROM public.chat_participants
      WHERE chat_participants.chat_id = calls.chat_id
      AND chat_participants.user_id = auth.uid()
    )
  );

-- Users can create calls
CREATE POLICY "Users can create calls" ON public.calls
  FOR INSERT WITH CHECK (auth.uid() = caller_id);

-- Users can update calls they are part of
CREATE POLICY "Users can update their calls" ON public.calls
  FOR UPDATE USING (
    caller_id = auth.uid() OR
    EXISTS (
      SELECT 1 FROM public.call_participants
      WHERE call_participants.call_id = calls.id
      AND call_participants.user_id = auth.uid()
    )
  );

-- 5. RLS Policies for call_participants
-- Users can view participants of calls they are part of
CREATE POLICY "Users can view call participants" ON public.call_participants
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.calls
      WHERE calls.id = call_participants.call_id
      AND (calls.caller_id = auth.uid() OR
        EXISTS (
          SELECT 1 FROM public.call_participants cp
          WHERE cp.call_id = calls.id AND cp.user_id = auth.uid()
        )
      )
    )
  );

-- Users can join calls
CREATE POLICY "Users can join calls" ON public.call_participants
  FOR INSERT WITH CHECK (auth.uid() = user_id);

-- Users can update their own participation
CREATE POLICY "Users can update their participation" ON public.call_participants
  FOR UPDATE USING (auth.uid() = user_id);

-- 6. Enable Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.calls;
ALTER PUBLICATION supabase_realtime ADD TABLE public.call_participants;

-- 7. Create index for faster queries
CREATE INDEX IF NOT EXISTS idx_calls_chat_id ON public.calls(chat_id);
CREATE INDEX IF NOT EXISTS idx_calls_caller_id ON public.calls(caller_id);
CREATE INDEX IF NOT EXISTS idx_calls_status ON public.calls(status);
CREATE INDEX IF NOT EXISTS idx_call_participants_call_id ON public.call_participants(call_id);
