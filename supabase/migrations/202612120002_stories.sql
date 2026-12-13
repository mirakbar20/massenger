-- ============================================================
-- 202612120002_stories.sql — 24-hour Stories / Status
-- Idempotent migration. Apply manually (Supabase SQL Editor / CLI).
--
-- Adds:
--   1. public.stories + public.story_views
--   2. RLS: active stories visible to authenticated users, own
--      insert/delete, view history for the story owner or viewer
--   3. get_active_stories() RPC: story + author profile + viewed flag
--      + view count, only non-expired stories, newest first
--   4. view_story(uuid) RPC: idempotent view marker
-- ============================================================

CREATE TABLE IF NOT EXISTS public.stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content TEXT NOT NULL,
  background_color TEXT NOT NULL DEFAULT '#2AABEE',
  image_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '24 hours'),
  CONSTRAINT stories_content_length_check
    CHECK (char_length(content) BETWEEN 1 AND 500)
);

CREATE INDEX IF NOT EXISTS stories_user_expiry_idx
  ON public.stories (user_id, expires_at);
CREATE INDEX IF NOT EXISTS stories_expiry_idx
  ON public.stories (expires_at);

CREATE TABLE IF NOT EXISTS public.story_views (
  story_id UUID NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  viewer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  viewed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (story_id, viewer_id)
);

CREATE INDEX IF NOT EXISTS story_views_viewer_idx
  ON public.story_views (viewer_id);

ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------
-- stories RLS
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Active stories are visible to authenticated users" ON public.stories;
CREATE POLICY "Active stories are visible to authenticated users" ON public.stories
  FOR SELECT TO authenticated
  USING (expires_at > NOW());

DROP POLICY IF EXISTS "Users can insert their own stories" ON public.stories;
CREATE POLICY "Users can insert their own stories" ON public.stories
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    -- The product promise is a 24-hour status: reject client-supplied
    -- expiry values that would keep a story alive longer.
    AND expires_at > NOW()
    AND expires_at <= NOW() + INTERVAL '24 hours'
  );

DROP POLICY IF EXISTS "Users can delete their own stories" ON public.stories;
CREATE POLICY "Users can delete their own stories" ON public.stories
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- ------------------------------------------------------------
-- story_views RLS
--   The story owner can see who viewed their active story; a viewer
--   can see only their own view rows. The stories subquery is itself
--   subject to stories RLS, so expired stories stay private.
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Story views are visible to the owner and viewer" ON public.story_views;
CREATE POLICY "Story views are visible to the owner and viewer" ON public.story_views
  FOR SELECT TO authenticated
  USING (
    viewer_id = auth.uid()
    OR EXISTS (
      SELECT 1
      FROM public.stories s
      WHERE s.id = story_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Users can mark visible stories as viewed" ON public.story_views;
CREATE POLICY "Users can mark visible stories as viewed" ON public.story_views
  FOR INSERT TO authenticated
  WITH CHECK (
    viewer_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.stories s
      WHERE s.id = story_id
        AND s.expires_at > NOW()
    )
  );

-- ------------------------------------------------------------
-- get_active_stories: one row per active story for the whole feed.
-- Enforces authentication explicitly because SECURITY DEFINER
-- bypasses the table-level RLS.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_active_stories()
RETURNS TABLE (
  id UUID,
  user_id UUID,
  content TEXT,
  background_color TEXT,
  image_url TEXT,
  created_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ,
  author_name TEXT,
  author_username TEXT,
  author_avatar TEXT,
  viewed BOOLEAN,
  view_count INTEGER
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.user_id,
    s.content,
    s.background_color,
    s.image_url,
    s.created_at,
    s.expires_at,
    COALESCE(p.full_name, p.username, 'Пользователь') AS author_name,
    p.username AS author_username,
    p.avatar_url AS author_avatar,
    EXISTS (
      SELECT 1
      FROM public.story_views v
      WHERE v.story_id = s.id
        AND v.viewer_id = auth.uid()
    ) AS viewed,
    CASE
      WHEN s.user_id = auth.uid() THEN (
        SELECT count(*)::INTEGER
        FROM public.story_views v
        WHERE v.story_id = s.id
      )
      ELSE 0
    END AS view_count
  FROM public.stories s
  JOIN public.profiles p ON p.id = s.user_id
  WHERE s.expires_at > NOW()
  ORDER BY s.created_at DESC, s.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_stories() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_stories() TO authenticated;

-- ------------------------------------------------------------
-- view_story: idempotent, no-op for missing/expired stories.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.view_story(p_story_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_viewer UUID := auth.uid();
BEGIN
  IF v_viewer IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  IF p_story_id IS NULL THEN
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.stories s
    WHERE s.id = p_story_id
      AND s.expires_at > NOW()
  ) THEN
    RETURN;
  END IF;

  INSERT INTO public.story_views (story_id, viewer_id)
  VALUES (p_story_id, v_viewer)
  ON CONFLICT (story_id, viewer_id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.view_story(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.view_story(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
