-- ============================================================
-- FIX: RLS Infinite Recursion & Missing RPC
-- ============================================================

-- 1. Исправляем рекурсию в политиках (Infinite recursion detected in policy)
-- Удаляем старые политики, которые ссылаются друг на друга
DROP POLICY IF EXISTS "projects_select" ON public.projects;
DROP POLICY IF EXISTS "members_select" ON public.project_members;

-- Создаём новые политики без циклических зависимостей
CREATE POLICY "projects_select" ON public.projects 
  FOR SELECT USING (
    auth.uid() = owner_id OR 
    id IN (SELECT project_id FROM public.project_members WHERE user_id = auth.uid())
  );

CREATE POLICY "members_select" ON public.project_members 
  FOR SELECT USING (
    user_id = auth.uid() OR 
    project_id IN (SELECT id FROM public.projects WHERE owner_id = auth.uid())
  );


-- 2. Добавляем недостающую функцию touch_last_seen() (Ошибка 404 Not Found)
-- Сначала убедимся, что колонка last_seen существует
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS last_seen TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL;

-- Создаем саму RPC функцию
CREATE OR REPLACE FUNCTION public.touch_last_seen()
RETURNS void AS $$
BEGIN
  UPDATE public.profiles 
  SET last_seen = timezone('utc'::text, now())
  WHERE id = auth.uid();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
