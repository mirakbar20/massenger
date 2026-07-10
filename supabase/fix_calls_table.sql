CREATE TABLE IF NOT EXISTS public.calls (id UUID DEFAULT gen_random_uuid() PRIMARY KEY, chat_id UUID REFERENCES public.chats(id) ON DELETE CASCADE, caller_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL, type TEXT NOT NULL DEFAULT 'video', status TEXT NOT NULL DEFAULT 'ringing', room_name TEXT, started_at TIMESTAMPTZ, ended_at TIMESTAMPTZ, duration INTEGER DEFAULT 0, created_at TIMESTAMPTZ DEFAULT now() NOT NULL);

ALTER TABLE public.calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their calls" ON public.calls;
DROP POLICY IF EXISTS "Users can create calls" ON public.calls;
DROP POLICY IF EXISTS "Users can update their calls" ON public.calls;

CREATE POLICY "Users can view their calls" ON public.calls FOR SELECT USING (caller_id = auth.uid() OR EXISTS (SELECT 1 FROM public.chat_participants WHERE chat_participants.chat_id = calls.chat_id AND chat_participants.user_id = auth.uid()));

CREATE POLICY "Users can create calls" ON public.calls FOR INSERT WITH CHECK (auth.uid() = caller_id);

CREATE POLICY "Users can update their calls" ON public.calls FOR UPDATE USING (caller_id = auth.uid());
