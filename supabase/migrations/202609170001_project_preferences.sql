-- Per-user project UI preferences.
-- Keeps integration/widget selections synced without exposing one user's
-- private layout preferences to other project members.

CREATE TABLE IF NOT EXISTS public.project_preferences (
  project_id UUID NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  widgets TEXT[] NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (project_id, user_id)
);

ALTER TABLE public.project_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "project preferences select own" ON public.project_preferences;
CREATE POLICY "project preferences select own"
  ON public.project_preferences FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "project preferences insert own member" ON public.project_preferences;
CREATE POLICY "project preferences insert own member"
  ON public.project_preferences FOR INSERT
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.projects p
      LEFT JOIN public.project_members pm ON pm.project_id = p.id AND pm.user_id = auth.uid()
      WHERE p.id = project_preferences.project_id
        AND (p.owner_id = auth.uid() OR pm.user_id IS NOT NULL)
    )
  );

DROP POLICY IF EXISTS "project preferences update own" ON public.project_preferences;
CREATE POLICY "project preferences update own"
  ON public.project_preferences FOR UPDATE
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "project preferences delete own" ON public.project_preferences;
CREATE POLICY "project preferences delete own"
  ON public.project_preferences FOR DELETE
  USING (user_id = auth.uid());

CREATE INDEX IF NOT EXISTS idx_project_preferences_user
  ON public.project_preferences(user_id);
