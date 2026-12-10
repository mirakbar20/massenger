-- ============================================================
-- Link tasks to the chat they were created from — 2026-12-10
-- Enables the Team Hub Plan widget to show real tasks for the open chat
-- without exposing unrelated project tasks.
-- ============================================================

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS chat_id UUID REFERENCES public.chats(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS tasks_chat_created_idx
  ON public.tasks (chat_id, created_at DESC);

DROP POLICY IF EXISTS "tasks_chat_members_select" ON public.tasks;
CREATE POLICY "tasks_chat_members_select" ON public.tasks
  FOR SELECT TO authenticated
  USING (
    chat_id IS NOT NULL
    AND public.is_chat_member(chat_id, auth.uid())
  );

NOTIFY pgrst, 'reload schema';
