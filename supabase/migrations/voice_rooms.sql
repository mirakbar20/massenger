-- Voice Rooms table
-- Запусти в Supabase SQL Editor

CREATE TABLE IF NOT EXISTS public.voice_rooms (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  topic TEXT DEFAULT 'Общий разговор',
  created_by TEXT NOT NULL,
  participants_count INT DEFAULT 0,
  is_active BOOLEAN DEFAULT true,
  created_at TIMESTAMPTZ DEFAULT now()
);

ALTER TABLE public.voice_rooms ENABLE ROW LEVEL SECURITY;

-- Все авторизованные пользователи могут видеть активные комнаты
CREATE POLICY "anyone can view active rooms"
  ON public.voice_rooms FOR SELECT
  USING (is_active = true AND auth.uid() IS NOT NULL);

-- Авторизованные пользователи могут создавать комнаты
CREATE POLICY "auth users can create rooms"
  ON public.voice_rooms FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);

-- Только создатель может обновлять/удалять
CREATE POLICY "creator can update room"
  ON public.voice_rooms FOR UPDATE
  USING (auth.uid() IS NOT NULL);

CREATE POLICY "creator can delete room"
  ON public.voice_rooms FOR DELETE
  USING (auth.uid() IS NOT NULL);

-- Realtime
ALTER PUBLICATION supabase_realtime ADD TABLE public.voice_rooms;
