-- ============================================================
-- Supabase Migration: SuperApp Features
-- Discord (Servers, Voice), Telegram (Folders, Channels), Slack (Threads), WhatsApp (Stories)
-- ============================================================

-- 1. Расширение типов
ALTER TYPE chat_type ADD VALUE IF NOT EXISTS 'channel';
ALTER TYPE chat_type ADD VALUE IF NOT EXISTS 'server_channel';
CREATE TYPE server_role AS ENUM ('owner', 'admin', 'member');
CREATE TYPE channel_type AS ENUM ('text', 'voice');

-- 2. Таблица Servers (Серверы a-la Discord)
CREATE TABLE public.servers (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  name TEXT NOT NULL,
  avatar_url TEXT,
  owner_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 3. Таблица Server Members
CREATE TABLE public.server_members (
  server_id UUID REFERENCES public.servers(id) ON DELETE CASCADE,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  role server_role NOT NULL DEFAULT 'member',
  joined_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
  PRIMARY KEY (server_id, user_id)
);

-- 4. Таблица Server Channels (Каналы внутри сервера)
CREATE TABLE public.server_channels (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  server_id UUID REFERENCES public.servers(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  type channel_type NOT NULL DEFAULT 'text',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 5. Таблица Chat Folders (Папки чатов a-la Telegram)
CREATE TABLE public.chat_folders (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  icon TEXT, -- Название иконки (например, ionicons)
  included_chats UUID[] DEFAULT '{}'::uuid[], -- Массив ID чатов, входящих в папку
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 6. Расширение Messages (Треды a-la Slack, Исчезающие медиа a-la WhatsApp)
ALTER TABLE public.messages
ADD COLUMN parent_id UUID REFERENCES public.messages(id) ON DELETE CASCADE, -- Для тредов
ADD COLUMN is_view_once BOOLEAN DEFAULT false; -- Одноразовый просмотр

-- 7. Таблица Stories (Истории / Статусы a-la WhatsApp/Snapchat)
CREATE TABLE public.stories (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  media_url TEXT NOT NULL,
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL, -- Должно быть now() + 24 hours
  created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

-- 8. RLS Policies
ALTER TABLE public.servers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.server_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.server_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;

-- Простые политики на чтение и запись (для демо можно ослабить, но лучше сделать базовые)
CREATE POLICY "Servers viewable by everyone" ON public.servers FOR SELECT USING (true);
CREATE POLICY "Servers insertable by auth users" ON public.servers FOR INSERT WITH CHECK (auth.uid() = owner_id);

CREATE POLICY "Server members viewable by everyone" ON public.server_members FOR SELECT USING (true);
CREATE POLICY "Server members insertable by auth users" ON public.server_members FOR INSERT WITH CHECK (true);

CREATE POLICY "Server channels viewable by everyone" ON public.server_channels FOR SELECT USING (true);
CREATE POLICY "Server channels insertable by auth users" ON public.server_channels FOR INSERT WITH CHECK (true);

CREATE POLICY "Folders viewable only by owner" ON public.chat_folders FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Folders manageable by owner" ON public.chat_folders FOR ALL USING (auth.uid() = user_id);

CREATE POLICY "Stories viewable by everyone" ON public.stories FOR SELECT USING (true);
CREATE POLICY "Stories manageable by owner" ON public.stories FOR ALL USING (auth.uid() = user_id);

-- Добавляем новые таблицы в Realtime публикацию
ALTER PUBLICATION supabase_realtime ADD TABLE public.servers;
ALTER PUBLICATION supabase_realtime ADD TABLE public.server_members;
ALTER PUBLICATION supabase_realtime ADD TABLE public.server_channels;
ALTER PUBLICATION supabase_realtime ADD TABLE public.stories;
