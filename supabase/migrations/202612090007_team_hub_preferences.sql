-- Team Hub widget visibility per user — 2026-12-10
CREATE TABLE IF NOT EXISTS public.team_hub_preferences (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  hidden JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.team_hub_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "team hub preferences owner" ON public.team_hub_preferences;
CREATE POLICY "team hub preferences owner" ON public.team_hub_preferences
  FOR ALL TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

NOTIFY pgrst, 'reload schema';
