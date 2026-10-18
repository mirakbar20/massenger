-- Voice Rooms table
-- Запусти в Supabase SQL Editor

CREATE TABLE IF NOT EXISTS public.voice_rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  topic TEXT DEFAULT 'Общий разговор',
  created_by TEXT NOT NULL,
  creator_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  participants_count INT DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.voice_rooms
  ADD COLUMN IF NOT EXISTS creator_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE;

ALTER TABLE public.voice_rooms ENABLE ROW LEVEL SECURITY;

-- Все авторизованные пользователи могут видеть активные комнаты
CREATE POLICY "anyone can view active rooms"
  ON public.voice_rooms FOR SELECT
  USING (is_active = true AND auth.uid() IS NOT NULL);

-- Авторизованные пользователи могут создавать комнаты
CREATE POLICY "auth users can create rooms"
  ON public.voice_rooms FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL AND (creator_id IS NULL OR creator_id = auth.uid()));

-- Только создатель может обновлять/удалять
CREATE POLICY "creator can update room"
  ON public.voice_rooms FOR UPDATE
  USING (creator_id = auth.uid());

CREATE POLICY "creator can delete room"
  ON public.voice_rooms FOR DELETE
  USING (creator_id = auth.uid());

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_rooms;
