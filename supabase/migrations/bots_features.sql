-- ============================================================
-- Supabase Migration: Bot Platform & AI Agents
-- ============================================================

-- 1. Таблица Bots (Боты)
CREATE TABLE public.bots (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  avatar_url TEXT,
  api_token TEXT UNIQUE NOT NULL,
  creator_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 2. Обновление Profiles для поддержки системного флага бота
ALTER TABLE public.profiles
ADD COLUMN is_bot BOOLEAN DEFAULT false;

-- 3. Обновление Messages для поддержки Inline Keyboards (интерактивных кнопок)
ALTER TABLE public.messages
ADD COLUMN inline_keyboard JSONB DEFAULT NULL;

-- 4. RLS Policies для ботов
ALTER TABLE public.bots ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Bots viewable by everyone" ON public.bots FOR SELECT USING (true);
CREATE POLICY "Bots insertable by auth users" ON public.bots FOR INSERT WITH CHECK (auth.uid() = creator_id);
CREATE POLICY "Bots manageable by creator" ON public.bots FOR ALL USING (auth.uid() = creator_id);

-- Добавляем в Realtime публикацию
ALTER PUBLICATION supabase_realtime ADD TABLE public.bots;

-- Системная вставка: Бот @NexusAI (демо)
-- В реальном продакшене id лучше сгенерировать детерминированно, но для примера оставим автогенерацию или просто фиктивный UUID.
INSERT INTO public.profiles (id, username, is_bot)
VALUES ('00000000-0000-0000-0000-000000000001', 'NexusAI', true)
ON CONFLICT (id) DO NOTHING;
