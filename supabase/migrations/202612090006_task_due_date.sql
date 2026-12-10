-- Task due dates for the Team Hub calendar — 2026-12-10
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS due_date DATE;

CREATE INDEX IF NOT EXISTS tasks_chat_due_idx
  ON public.tasks (chat_id, due_date);

NOTIFY pgrst, 'reload schema';
