-- ============================================================
-- Core repair — 2026-10-18
-- Идемпотентная миграция: безопасно запускать повторно.
-- Применение: Supabase → SQL Editor → вставить целиком → Run.
-- Либо: supabase db push (файл назван по конвенции <timestamp>_name.sql).
--
-- Что закрывает (проверено на живой базе 18.10.2026):
--   1. отсутствующие Storage-бакеты avatars / covers / project-files
--      и политики загрузки для всех четырёх бакетов (chat-media уже есть);
--   2. отсутствующую таблицу push_tokens — без неё push не работают вообще;
--   3. отсутствующую таблицу call_participants — без неё звонок нельзя принять;
--   4. политики calls: принимающая сторона (участник чата) может ответить;
--   5. идемпотентность сообщений: частичный уникальный индекс заменяется на
--      полный, иначе PostgREST не может вывести его для upsert (onConflict →
--      42P10) и повторная отправка создаёт дубликаты;
--   6. Realtime: messages / calls / call_participants в публикации + REPLICA IDENTITY;
--   7. profiles.phone — экран профиля читает колонку, которой не было;
--   8. защита от повышения роли в chat_participants до админа участником.
-- ============================================================

-- ------------------------------------------------------------
-- 1. Хелперы (SECURITY DEFINER, чтобы не было рекурсии в RLS)
-- ------------------------------------------------------------

-- Членство в проекте по текстовому id (безопасно к мусорным путям в Storage).
CREATE OR REPLACE FUNCTION public.is_project_member(p_project_id TEXT, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_project_id IS NULL OR p_user_id IS NULL THEN
    RETURN FALSE;
  END IF;
  IF p_project_id !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1 FROM public.project_members pm
    WHERE pm.project_id = p_project_id::uuid
      AND pm.user_id = p_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_project_member(TEXT, UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_project_member(TEXT, UUID) TO authenticated;

-- Видимость звонка: инициатор, участник звонка или участник чата.
CREATE OR REPLACE FUNCTION public.can_access_call(p_call_id UUID, p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_call_id IS NULL OR p_user_id IS NULL THEN
    RETURN FALSE;
  END IF;
  RETURN EXISTS (
    SELECT 1
    FROM public.calls c
    WHERE c.id = p_call_id
      AND (
        c.caller_id = p_user_id
        OR (c.chat_id IS NOT NULL AND public.is_chat_member(c.chat_id, p_user_id))
        OR EXISTS (
          SELECT 1 FROM public.call_participants cp
          WHERE cp.call_id = c.id AND cp.user_id = p_user_id
        )
      )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.can_access_call(UUID, UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.can_access_call(UUID, UUID) TO authenticated;

-- ------------------------------------------------------------
-- 2. Storage: недостающие бакеты
-- ------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public)
VALUES
  ('chat-media',    'chat-media',    TRUE),
  ('avatars',       'avatars',       TRUE),
  ('covers',        'covers',        TRUE),
  ('project-files', 'project-files', FALSE)
ON CONFLICT (id) DO NOTHING;

-- chat-media / avatars / covers рендерятся по публичному URL в клиенте.
UPDATE storage.buckets SET public = TRUE  WHERE id IN ('chat-media', 'avatars', 'covers');
-- project-files отдаётся только через signed URL.
UPDATE storage.buckets SET public = FALSE WHERE id = 'project-files';

-- ------------------------------------------------------------
-- 3. Storage: политики объектов
--    Сначала удаляем все известные варианты имён из прежних миграций.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "authenticated can upload chat media"   ON storage.objects;
DROP POLICY IF EXISTS "authenticated can read chat media"     ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can upload"        ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users can view"          ON storage.objects;
DROP POLICY IF EXISTS "users can update own chat media"       ON storage.objects;
DROP POLICY IF EXISTS "users can delete own chat media"       ON storage.objects;
DROP POLICY IF EXISTS "chat media upload own folder"          ON storage.objects;
DROP POLICY IF EXISTS "chat media read authenticated"         ON storage.objects;
DROP POLICY IF EXISTS "chat media update own objects"         ON storage.objects;
DROP POLICY IF EXISTS "chat media delete own objects"         ON storage.objects;
DROP POLICY IF EXISTS "chat media read"                       ON storage.objects;
DROP POLICY IF EXISTS "chat media insert own folder"          ON storage.objects;
DROP POLICY IF EXISTS "chat media update own folder"          ON storage.objects;
DROP POLICY IF EXISTS "chat media delete own folder"          ON storage.objects;
DROP POLICY IF EXISTS "avatars read"                          ON storage.objects;
DROP POLICY IF EXISTS "avatars insert own folder"             ON storage.objects;
DROP POLICY IF EXISTS "avatars update own folder"             ON storage.objects;
DROP POLICY IF EXISTS "avatars delete own folder"             ON storage.objects;
DROP POLICY IF EXISTS "covers read"                           ON storage.objects;
DROP POLICY IF EXISTS "covers insert own folder"              ON storage.objects;
DROP POLICY IF EXISTS "covers update own folder"              ON storage.objects;
DROP POLICY IF EXISTS "covers delete own folder"              ON storage.objects;
DROP POLICY IF EXISTS "project files read members"            ON storage.objects;
DROP POLICY IF EXISTS "project files insert own folder"       ON storage.objects;
DROP POLICY IF EXISTS "project files update own folder"       ON storage.objects;
DROP POLICY IF EXISTS "project files delete own folder"       ON storage.objects;

-- chat-media: читают все авторизованные, пишут только в свою папку <uid>/...
CREATE POLICY "chat media read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'chat-media');

CREATE POLICY "chat media insert own folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "chat media update own folder" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "chat media delete own folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'chat-media'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- avatars / covers: та же схема, путь <uid>/<file>
CREATE POLICY "avatars read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'avatars');

CREATE POLICY "avatars insert own folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "avatars update own folder" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "avatars delete own folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'avatars'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "covers read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'covers');

CREATE POLICY "covers insert own folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'covers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "covers update own folder" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'covers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'covers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "covers delete own folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'covers'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- project-files: приватный, путь <uid>/<project_id>/<file>
CREATE POLICY "project files read members" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'project-files'
    AND public.is_project_member((storage.foldername(name))[2], auth.uid())
  );

CREATE POLICY "project files insert own folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'project-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.is_project_member((storage.foldername(name))[2], auth.uid())
  );

CREATE POLICY "project files update own folder" ON storage.objects
  FOR UPDATE TO authenticated
  USING (
    bucket_id = 'project-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'project-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "project files delete own folder" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'project-files'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- ------------------------------------------------------------
-- 4. push_tokens — таблицы не было, push не работали
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.push_tokens (
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  token      TEXT NOT NULL,
  platform   TEXT NOT NULL DEFAULT 'expo',
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, token)
);

ALTER TABLE public.push_tokens ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their push tokens"   ON public.push_tokens;
DROP POLICY IF EXISTS "Users can insert their push tokens" ON public.push_tokens;
DROP POLICY IF EXISTS "Users can update their push tokens" ON public.push_tokens;
DROP POLICY IF EXISTS "Users can delete their push tokens" ON public.push_tokens;

CREATE POLICY "Users can view their push tokens" ON public.push_tokens
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Users can insert their push tokens" ON public.push_tokens
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update their push tokens" ON public.push_tokens
  FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can delete their push tokens" ON public.push_tokens
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_push_tokens_user_id ON public.push_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_push_tokens_active  ON public.push_tokens (user_id) WHERE is_active;

CREATE OR REPLACE FUNCTION public.cleanup_old_push_tokens()
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.push_tokens
  WHERE is_active = FALSE
    AND updated_at < now() - INTERVAL '30 days';
$$;

REVOKE ALL ON FUNCTION public.cleanup_old_push_tokens() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_push_tokens() TO service_role;

-- ------------------------------------------------------------
-- 5. call_participants — таблицы не было, принять звонок невозможно
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.call_participants (
  call_id          UUID NOT NULL REFERENCES public.calls(id) ON DELETE CASCADE,
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  joined_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  left_at          TIMESTAMPTZ,
  is_muted         BOOLEAN NOT NULL DEFAULT FALSE,
  is_video_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  PRIMARY KEY (call_id, user_id)
);

ALTER TABLE public.call_participants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view call participants"      ON public.call_participants;
DROP POLICY IF EXISTS "Users can join calls"                  ON public.call_participants;
DROP POLICY IF EXISTS "Users can update their participation"  ON public.call_participants;
DROP POLICY IF EXISTS "call participants read"                ON public.call_participants;
DROP POLICY IF EXISTS "call participants join"                ON public.call_participants;
DROP POLICY IF EXISTS "call participants update own"           ON public.call_participants;
DROP POLICY IF EXISTS "call participants leave"                ON public.call_participants;

CREATE POLICY "call participants read" ON public.call_participants
  FOR SELECT TO authenticated
  USING (public.can_access_call(call_id, auth.uid()));

CREATE POLICY "call participants join" ON public.call_participants
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "call participants update own" ON public.call_participants
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "call participants leave" ON public.call_participants
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_call_participants_call_id ON public.call_participants (call_id);
CREATE INDEX IF NOT EXISTS idx_call_participants_user_id ON public.call_participants (user_id);

-- ------------------------------------------------------------
-- 6. calls: принимающая сторона должна уметь ответить/отклонить
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Users can view their calls"   ON public.calls;
DROP POLICY IF EXISTS "Users can create calls"       ON public.calls;
DROP POLICY IF EXISTS "Users can update their calls" ON public.calls;

CREATE POLICY "Users can view their calls" ON public.calls
  FOR SELECT TO authenticated
  USING (
    caller_id = auth.uid()
    OR (chat_id IS NOT NULL AND public.is_chat_member(chat_id, auth.uid()))
    OR EXISTS (
      SELECT 1 FROM public.call_participants cp
      WHERE cp.call_id = calls.id AND cp.user_id = auth.uid()
    )
  );

CREATE POLICY "Users can create calls" ON public.calls
  FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = caller_id
    AND (chat_id IS NULL OR public.is_chat_member(chat_id, auth.uid()))
  );

CREATE POLICY "Users can update their calls" ON public.calls
  FOR UPDATE TO authenticated
  USING (
    caller_id = auth.uid()
    OR (chat_id IS NOT NULL AND public.is_chat_member(chat_id, auth.uid()))
  )
  WITH CHECK (
    caller_id = auth.uid()
    OR (chat_id IS NOT NULL AND public.is_chat_member(chat_id, auth.uid()))
  );

CREATE INDEX IF NOT EXISTS idx_calls_chat_id   ON public.calls (chat_id);
CREATE INDEX IF NOT EXISTS idx_calls_caller_id ON public.calls (caller_id);
CREATE INDEX IF NOT EXISTS idx_calls_status    ON public.calls (status);

-- ------------------------------------------------------------
-- 7. messages: идемпотентность отправки
--    Частичный индекс PostgREST не выводит для upsert(onConflict) → 42P10.
--    Полный уникальный индекс решает проблему; NULL-ы остаются различимыми.
-- ------------------------------------------------------------
DO $$
DECLARE
  v_dupes INTEGER;
BEGIN
  SELECT count(*) INTO v_dupes
  FROM (
    SELECT 1
    FROM public.messages
    WHERE client_message_id IS NOT NULL
    GROUP BY sender_id, client_message_id
    HAVING count(*) > 1
  ) d;

  IF v_dupes > 0 THEN
    RAISE NOTICE 'Идемпотентность: найдено % групп дубликатов (sender_id, client_message_id). Индекс не создан, разберитесь с дублями вручную.', v_dupes;
  ELSE
    DROP INDEX IF EXISTS public.messages_sender_client_message_id_uidx;
    CREATE UNIQUE INDEX IF NOT EXISTS messages_sender_client_message_id_key
      ON public.messages (sender_id, client_message_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS messages_chat_created_at_idx
  ON public.messages (chat_id, created_at DESC);

-- ------------------------------------------------------------
-- 8. Realtime
-- ------------------------------------------------------------
ALTER TABLE public.messages          REPLICA IDENTITY FULL;
ALTER TABLE public.calls             REPLICA IDENTITY FULL;
ALTER TABLE public.call_participants REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
END $$;

DO $$
DECLARE
  v_table TEXT;
  v_tables TEXT[] := ARRAY['messages', 'calls', 'call_participants'];
BEGIN
  FOREACH v_table IN ARRAY v_tables LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END $$;

-- ------------------------------------------------------------
-- 9. profiles.phone — колонка читается экраном профиля
-- ------------------------------------------------------------
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS phone TEXT;

-- ------------------------------------------------------------
-- 10. chat_participants: запрет самостоятельного повышения до админа
--     (политика UPDATE в 202607210001 разрешала участнику поменять себе role)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_participant_role_escalation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    -- auth.uid() = NULL означает серверный вызов (service_role / миграция).
    IF auth.uid() IS NOT NULL AND NOT public.is_chat_admin(OLD.chat_id, auth.uid()) THEN
      RAISE EXCEPTION 'Only chat admins can change participant roles';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_participants_role_guard ON public.chat_participants;
CREATE TRIGGER chat_participants_role_guard
  BEFORE UPDATE ON public.chat_participants
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_participant_role_escalation();

-- ============================================================
-- Проверка после применения:
--   SELECT id, public FROM storage.buckets WHERE id IN ('chat-media','avatars','covers','project-files');
--   SELECT to_regclass('public.push_tokens'), to_regclass('public.call_participants');
--   SELECT indexdef FROM pg_indexes WHERE tablename = 'messages' AND indexname LIKE '%client_message_id%';
-- ============================================================
