-- ============================================================
-- Migration: Contacts System + Blocking
-- ============================================================

-- 1. Таблица контактов (имена для других пользователей)
CREATE TABLE IF NOT EXISTS public.contacts (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  contact_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  custom_name TEXT, -- "Мама", "Папа", "Алёна" и т.д.
  is_favorite BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  UNIQUE(user_id, contact_id)
);

-- 2. Таблица блокировок
CREATE TABLE IF NOT EXISTS public.blocked_users (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  blocked_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE NOT NULL,
  created_at TIMESTAMPTZ DEFAULT now() NOT NULL,
  UNIQUE(user_id, blocked_id)
);

-- 3. RLS для contacts
ALTER TABLE public.contacts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their own contacts" ON public.contacts
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can add contacts" ON public.contacts
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update their contacts" ON public.contacts
  FOR UPDATE USING (auth.uid() = user_id);

CREATE POLICY "Users can delete their contacts" ON public.contacts
  FOR DELETE USING (auth.uid() = user_id);

-- 4. RLS для blocked_users
ALTER TABLE public.blocked_users ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Users can view their blocked list" ON public.blocked_users
  FOR SELECT USING (auth.uid() = user_id);

CREATE POLICY "Users can block users" ON public.blocked_users
  FOR INSERT WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can unblock users" ON public.blocked_users
  FOR DELETE USING (auth.uid() = user_id);

-- 5. Запретить отправку сообщений заблокированным пользователям
-- (RLS policy для messages - проверка блокировки)
CREATE POLICY "Blocked users cannot send messages" ON public.messages
  FOR INSERT WITH CHECK (
    NOT EXISTS (
      SELECT 1 FROM public.blocked_users
      WHERE blocked_users.user_id = messages.sender_id
      AND blocked_users.blocked_id = auth.uid()
    )
  );

-- 6. Индексы
CREATE INDEX IF NOT EXISTS idx_contacts_user_id ON public.contacts(user_id);
CREATE INDEX IF NOT EXISTS idx_contacts_contact_id ON public.contacts(contact_id);
CREATE INDEX IF NOT EXISTS idx_blocked_users_user_id ON public.blocked_users(user_id);
CREATE INDEX IF NOT EXISTS idx_blocked_users_blocked_id ON public.blocked_users(blocked_id);

-- 7. Функция для проверки блокировки
CREATE OR REPLACE FUNCTION is_user_blocked(p_user_id UUID, p_blocked_by UUID)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM public.blocked_users
    WHERE user_id = p_blocked_by AND blocked_id = p_user_id
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
