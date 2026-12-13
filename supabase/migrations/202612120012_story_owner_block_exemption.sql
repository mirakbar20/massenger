-- ============================================================
-- 202612120012_story_owner_block_exemption.sql
-- A block between the author and another user must not hide the author's
-- own active story from the author's feed/view path.
-- ============================================================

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
      SELECT 1 FROM public.story_views v
      WHERE v.story_id = s.id AND v.viewer_id = auth.uid()
    ) AS viewed,
    CASE
      WHEN s.user_id = auth.uid() THEN (
        SELECT count(*)::INTEGER FROM public.story_views v WHERE v.story_id = s.id
      )
      ELSE 0
    END AS view_count
  FROM public.stories s
  JOIN public.profiles p ON p.id = s.user_id
  WHERE s.expires_at > NOW()
    AND (s.user_id = auth.uid() OR public.shares_chat_with(s.user_id))
    AND (
      s.user_id = auth.uid()
      OR NOT EXISTS (
        SELECT 1 FROM public.blocked_users b
        WHERE (b.user_id = auth.uid() AND b.blocked_id = s.user_id)
           OR (b.user_id = s.user_id AND b.blocked_id = auth.uid())
      )
    )
  ORDER BY s.created_at DESC, s.id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_stories() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_active_stories() TO authenticated;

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
      AND (s.user_id = v_viewer OR public.shares_chat_with(s.user_id))
      AND (
        s.user_id = v_viewer
        OR NOT EXISTS (
          SELECT 1 FROM public.blocked_users b
          WHERE (b.user_id = v_viewer AND b.blocked_id = s.user_id)
             OR (b.user_id = s.user_id AND b.blocked_id = v_viewer)
        )
      )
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
        AND (s.user_id = auth.uid() OR public.shares_chat_with(s.user_id))
        AND (
          s.user_id = auth.uid()
          OR NOT EXISTS (
            SELECT 1 FROM public.blocked_users b
            WHERE (b.user_id = auth.uid() AND b.blocked_id = s.user_id)
               OR (b.user_id = s.user_id AND b.blocked_id = auth.uid())
          )
        )
    )
  );

NOTIFY pgrst, 'reload schema';
