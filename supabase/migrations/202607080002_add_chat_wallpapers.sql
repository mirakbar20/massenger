-- ============================================================
-- Migration: Chat Wallpapers (Telegram-style)
-- ============================================================

-- 1. Добавляем поле wallpaper в таблицу chats
ALTER TABLE public.chats 
ADD COLUMN IF NOT EXISTS wallpaper_url TEXT DEFAULT NULL;

-- 2. Добавляем поле wallpaper в профили (для настройки по умолчанию)
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS default_wallpaper TEXT DEFAULT NULL;

-- 3. Таблица предустановленных обоев
CREATE TABLE IF NOT EXISTS public.wallpapers (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  category TEXT DEFAULT 'default', -- 'default' | 'nature' | 'abstract' | 'minimal' | 'dark'
  is_premium BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL
);

-- 4. RLS для wallpapers (все могут видеть)
ALTER TABLE public.wallpapers ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Wallpapers viewable by everyone" ON public.wallpapers
  FOR SELECT USING (true);

-- 5. Вставляем предустановленные обои
INSERT INTO public.wallpapers (name, url, category, is_premium) VALUES
  ('Синий градиент', 'https://images.unsplash.com/photo-1557683316-973673baf926?w=800', 'default', false),
  ('Розовый закат', 'https://images.unsplash.com/photo-1494500764479-0c8f2919a3d8?w=800', 'nature', false),
  ('Космос', 'https://images.unsplash.com/photo-1462331940025-496dfbfc7564?w=800', 'abstract', false),
  ('Горы', 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800', 'nature', false),
  ('Минимализм', 'https://images.unsplash.com/photo-1553356084-58ef4a67b2a7?w=800', 'minimal', false),
  ('Тёмный', 'https://images.unsplash.com/photo-1557682250-33bd709cbe85?w=800', 'dark', false),
  ('Океан', 'https://images.unsplash.com/photo-1505118380757-91f5f5632de0?w=800', 'nature', false),
  ('Градиент 2', 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?w=800', 'default', false),
  ('Звёзды', 'https://images.unsplash.com/photo-1419242902214-272b3f66ee7a?w=800', 'abstract', true),
  ('Золотой', 'https://images.unsplash.com/photo-1557682224-5b8590cd9ec5?w=800', 'premium', true)
ON CONFLICT DO NOTHING;

-- 6. Функция для установки обоев чата
CREATE OR REPLACE FUNCTION set_chat_wallpaper(
  p_chat_id UUID,
  p_wallpaper_url TEXT
)
RETURNS void AS $$
BEGIN
  UPDATE public.chats 
  SET wallpaper_url = p_wallpaper_url
  WHERE id = p_chat_id;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 7. Комментарий
COMMENT ON COLUMN public.chats.wallpaper_url IS 'URL обоев для чата (Telegram-style)';
COMMENT ON COLUMN public.profiles.default_wallpaper IS 'URL обоев по умолчанию для новых чатов';
