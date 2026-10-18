-- ============================================================
-- Chat core repair — 2026-10-18 (Phase 1)
-- Идемпотентная миграция: безопасно запускать повторно.
-- Применение: Supabase → SQL Editor → вставить целиком → Run.
--
-- Что закрывает (проверено на живой базе 18.10.2026):
--   1. set_reaction(...) — атомарная реакция. Политики UPDATE на messages
--      разрешают менять только СВОИ сообщения, поэтому реакция собеседника
--      через прямой UPDATE молча терялась. SECURITY DEFINER с проверкой
--      членства в чате решает проблему и убирает гонку read-modify-write.
--   2. mark_chat_read(...) — совместимое определение отметки прочтения
--      (на прод-базе функция уже существует с такой сигнатурой; включена
--      для чистых стендов и остаётся идемпотентной).
--   3. get_chat_unread_counts() — счётчики непрочитанных для списка чатов
--      одним запросом (messages.sender_id <> я AND created_at > last_read_at).
--   4. chats.pinned_message_id — серверный закреп сообщения в чате
--      (политика chats_update_member уже разрешает участнику менять чат).
-- ============================================================

-- ------------------------------------------------------------
-- 1. Реакции: атомарный add/remove
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_reaction(
  p_message_id UUID,
  p_emoji TEXT,
  p_add BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_chat_id   UUID;
  v_reactions JSONB;
  v_users     JSONB;
  v_uid       UUID := auth.uid();
  v_element   JSONB;
  v_new_users JSONB := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_emoji IS NULL OR length(p_emoji) = 0 OR length(p_emoji) > 32 THEN
    RAISE EXCEPTION 'Invalid reaction';
  END IF;

  SELECT m.chat_id, coalesce(m.reactions, '{}'::jsonb)
    INTO v_chat_id, v_reactions
  FROM public.messages m
  WHERE m.id = p_message_id
  FOR UPDATE;

  IF v_chat_id IS NULL THEN
    RAISE EXCEPTION 'Message not found';
  END IF;
  IF NOT public.is_chat_member(v_chat_id, v_uid) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;

  v_users := coalesce(v_reactions -> p_emoji, '[]'::jsonb);

  IF p_add THEN
    IF NOT v_users ? v_uid::text THEN
      v_users := v_users || to_jsonb(v_uid::text);
    END IF;
  ELSE
    FOR v_element IN SELECT jsonb_array_elements(v_users) LOOP
      IF v_element <> to_jsonb(v_uid::text) THEN
        v_new_users := v_new_users || v_element;
      END IF;
    END LOOP;
    v_users := v_new_users;
  END IF;

  IF jsonb_array_length(v_users) > 0 THEN
    v_reactions := jsonb_set(v_reactions, ARRAY[p_emoji], v_users, TRUE);
  ELSE
    v_reactions := v_reactions - p_emoji;
  END IF;

  UPDATE public.messages SET reactions = v_reactions WHERE id = p_message_id;

  RETURN v_reactions;
END;
$$;

REVOKE ALL ON FUNCTION public.set_reaction(UUID, TEXT, BOOLEAN) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.set_reaction(UUID, TEXT, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------
-- 2. Отметка прочтения (сигнатура совпадает с существующей на прод)
-- ------------------------------------------------------------
-- На чистых стендах колонки может не быть: без неё SQL-функция ниже
-- не создастся (PostgreSQL проверяет тело LANGUAGE sql).
ALTER TABLE public.chat_participants
  ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ;

CREATE OR REPLACE FUNCTION public.mark_chat_read(_chat_id UUID)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.chat_participants
  SET last_read_at = timezone('utc'::text, now())
  WHERE chat_id = _chat_id AND user_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.mark_chat_read(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.mark_chat_read(UUID) TO authenticated;

-- ------------------------------------------------------------
-- 3. Непрочитанные по чатам (одним запросом)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_chat_unread_counts()
RETURNS TABLE (chat_id UUID, unread_count BIGINT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT cp.chat_id, count(m.id)::bigint
  FROM public.chat_participants cp
  JOIN public.messages m ON m.chat_id = cp.chat_id
  WHERE cp.user_id = auth.uid()
    AND m.sender_id IS DISTINCT FROM auth.uid()
    AND m.deleted_at IS NULL
    AND (cp.last_read_at IS NULL OR m.created_at > cp.last_read_at)
  GROUP BY cp.chat_id;
$$;

REVOKE ALL ON FUNCTION public.get_chat_unread_counts() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_chat_unread_counts() TO authenticated;

-- ------------------------------------------------------------
-- 4. Закреплённое сообщение чата (серверное)
-- ------------------------------------------------------------
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS pinned_message_id UUID REFERENCES public.messages(id) ON DELETE SET NULL;

-- ============================================================
-- Проверка после применения:
--   SELECT public.set_reaction(NULL::uuid, 'x', true); -- ожидается ошибка (не аноним)
--   SELECT * FROM public.get_chat_unread_counts();
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='chats' AND column_name='pinned_message_id';
-- ============================================================
