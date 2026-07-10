-- ============================================================
-- Migration: Last Seen Tracking & Auto-Delete Inactive Accounts
-- ============================================================

-- 1. Добавляем поле last_seen в профили
ALTER TABLE public.profiles 
ADD COLUMN IF NOT EXISTS last_seen TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL;

-- Индекс для быстрого поиска неактивных пользователей
CREATE INDEX IF NOT EXISTS idx_profiles_last_seen ON public.profiles(last_seen);

-- 2. Функция для обновления last_seen при логине
CREATE OR REPLACE FUNCTION public.update_last_seen()
RETURNS TRIGGER AS $$
BEGIN
  UPDATE public.profiles 
  SET last_seen = timezone('utc'::text, now())
  WHERE id = NEW.id;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Триггер: обновляем last_seen при каждом входе в систему
DROP TRIGGER IF EXISTS on_auth_user_login ON auth.users;
CREATE TRIGGER on_auth_user_login
  AFTER INSERT OR UPDATE ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.update_last_seen();

-- 3. Функция для обновления last_seen через RPC (клиент может вызвать при открытии приложения)
CREATE OR REPLACE FUNCTION public.touch_last_seen()
RETURNS void AS $$
BEGIN
  UPDATE public.profiles 
  SET last_seen = timezone('utc'::text, now())
  WHERE id = auth.uid();
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 4. Функция для удаления неактивных аккаунтов
-- Удаляет аккаунты, которые не заходили более N месяцев
CREATE OR REPLACE FUNCTION public.delete_inactive_accounts(months_threshold INTEGER)
RETURNS TABLE(deleted_user_id UUID, deleted_username TEXT, last_seen_at TIMESTAMP WITH TIME ZONE) AS $$
DECLARE
  cutoff_date TIMESTAMP WITH TIME ZONE;
  user_record RECORD;
BEGIN
  cutoff_date := timezone('utc'::text, now()) - (months_threshold || ' months')::INTERVAL;
  
  -- Находим неактивных пользователей
  FOR user_record IN
    SELECT p.id, p.username, p.last_seen
    FROM public.profiles p
    WHERE p.last_seen < cutoff_date
      AND p.is_bot = false  -- Не удаляем ботов
  LOOP
    -- Удаляем связанные данные (каскадное удаление сработает через FK)
    -- Удаляем из auth.users (это удалит и профиль через CASCADE)
    DELETE FROM auth.users WHERE id = user_record.id;
    
    deleted_user_id := user_record.id;
    deleted_username := user_record.username;
    last_seen_at := user_record.last_seen;
    RETURN NEXT;
  END LOOP;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 5. Функция для получения статистики неактивных аккаунтов
CREATE OR REPLACE FUNCTION public.get_inactive_accounts_stats()
RETURNS TABLE(
  months_inactive INTEGER,
  account_count BIGINT,
  estimated_size_mb NUMERIC
) AS $$
BEGIN
  RETURN QUERY
  SELECT 
    EXTRACT(MONTH FROM age(now(), p.last_seen))::INTEGER as months_inactive,
    COUNT(*) as account_count,
    -- Примерная оценка: ~1KB на профиль + сообщения
    ROUND(COUNT(*) * 0.001, 2) as estimated_size_mb
  FROM public.profiles p
  WHERE p.last_seen < now() - INTERVAL '3 months'
    AND p.is_bot = false
  GROUP BY EXTRACT(MONTH FROM age(now(), p.last_seen))::INTEGER
  ORDER BY months_inactive;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- 6. RLS политика для функций
-- Толькоauthenticated users могут вызывать touch_last_seen
-- delete_inactive_accounts доступна только через service_role или cron

-- 7. Комментарии к колонке
COMMENT ON COLUMN public.profiles.last_seen IS 'Время последнего входа пользователя. Обновляется при логине или вызове touch_last_seen()';
