-- ============================================================
-- 202610180004_phase1_hardening.sql
-- Фаза 1 (hardening): закрывает находки аудита и QA.
--
-- Идемпотентно: можно применять повторно.
-- ============================================================

-- ------------------------------------------------------------
-- 0. last_read_at должен существовать и на чистом стенде.
--    На проде колонка уже есть — ALTER IF NOT EXISTS ничего не меняет.
-- ------------------------------------------------------------
ALTER TABLE public.chat_participants
  ADD COLUMN IF NOT EXISTS last_read_at TIMESTAMPTZ;

-- ------------------------------------------------------------
-- 1. Непрочитанные не должны учитывать soft-deleted сообщения.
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
-- 2. Звонки: владелец звонка (или админ чата) может удалить строку.
--    Раньше DELETE молча возвращал 0 строк, и история не чистилась.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS calls_delete_caller_or_admin ON public.calls;
CREATE POLICY calls_delete_caller_or_admin
  ON public.calls
  FOR DELETE
  TO authenticated
  USING (
    caller_id = auth.uid()
    OR (chat_id IS NOT NULL AND public.is_chat_admin(chat_id, auth.uid()))
  );

-- ------------------------------------------------------------
-- 3. Звонки: caller_id и chat_id неизменяемы (иначе участник мог
--    переписать авторство/привязать звонок к другому чату).
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.calls_protect_immutable_fields()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.caller_id IS DISTINCT FROM OLD.caller_id
     OR NEW.chat_id IS DISTINCT FROM OLD.chat_id THEN
    RAISE EXCEPTION 'caller_id and chat_id cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS calls_protect_immutable_fields ON public.calls;
CREATE TRIGGER calls_protect_immutable_fields
  BEFORE UPDATE ON public.calls
  FOR EACH ROW
  EXECUTE FUNCTION public.calls_protect_immutable_fields();

-- ------------------------------------------------------------
-- 4. messages UPDATE: restrictive-политика поверх существующих
--    permissive. Даже если старая политика проверяет только
--    sender_id, нельзя перенести сообщение в чужой чат.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS messages_update_member ON public.messages;
CREATE POLICY messages_update_member
  ON public.messages
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (sender_id = auth.uid() AND public.is_chat_member(chat_id, auth.uid()))
  WITH CHECK (sender_id = auth.uid() AND public.is_chat_member(chat_id, auth.uid()));

-- ------------------------------------------------------------
-- 5. call_participants: нельзя self-join в чужой звонок, даже зная
--    call_id. Репозиторная политика проверяла только user_id.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS call_participants_insert_member ON public.call_participants;
CREATE POLICY call_participants_insert_member
  ON public.call_participants
  AS RESTRICTIVE
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.can_access_call(call_id, auth.uid())
  );

DROP POLICY IF EXISTS call_participants_update_member ON public.call_participants;
CREATE POLICY call_participants_update_member
  ON public.call_participants
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()
    AND public.can_access_call(call_id, auth.uid())
  )
  WITH CHECK (
    user_id = auth.uid()
    AND public.can_access_call(call_id, auth.uid())
  );

-- ============================================================
-- Проверка после применения:
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='chat_participants'
--      AND column_name='last_read_at';
--   SELECT tablename, policyname, permissive, cmd FROM pg_policies
--    WHERE schemaname='public'
--      AND tablename IN ('calls','call_participants','messages')
--    ORDER BY tablename, policyname;
-- ============================================================
