-- ============================================================
-- 202612120006_security_review_fixes.sql
-- Fixes from the post-release security review:
--   1. Server-derived chat/workspace storage metering with per-object
--      uniqueness, upload-time quota enforcement and a per-user safety cap.
--   2. Story image URL validation and blocked-user filtering.
--   3. Scheduled-post edit/cancel permissions and publisher guards.
--   4. Retention based on closure/update time plus legal-hold flags.
--   5. Key-backup KDF defaults for new backups.
-- ============================================================

-- ------------------------------------------------------------
-- A. Chat -> workspace binding
--    Workspace storage is no longer trusted from the client. A chat can
--    be attached to a workspace by a workspace admin; all uploads in that
--    chat are then attributed to that workspace server-side.
-- ------------------------------------------------------------
ALTER TABLE public.chats
  ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES public.workspaces(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS chats_workspace_idx
  ON public.chats (workspace_id);

-- ------------------------------------------------------------
-- B. One meter row per storage object
--    chat_media_access remains the per-chat access map. Size/quota lives
--    here so forwarding the same object into N chats does not count N times.
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.storage_object_metering (
  object_path TEXT PRIMARY KEY,
  bucket_id TEXT NOT NULL,
  owner_id UUID NOT NULL,
  chat_id UUID REFERENCES public.chats(id) ON DELETE SET NULL,
  workspace_id UUID REFERENCES public.workspaces(id) ON DELETE SET NULL,
  size_bytes BIGINT NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS storage_object_metering_owner_idx
  ON public.storage_object_metering (owner_id);

CREATE INDEX IF NOT EXISTS storage_object_metering_workspace_idx
  ON public.storage_object_metering (workspace_id);

ALTER TABLE public.storage_object_metering ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.storage_object_metering FROM PUBLIC, anon, authenticated;

-- Backfill existing objects. Old paths do not carry a chat id, so use the
-- first registered chat/workspace mapping when one exists. Unregistered
-- objects are still counted against their owner's safety cap.
INSERT INTO public.storage_object_metering (
  object_path, bucket_id, owner_id, chat_id, workspace_id, size_bytes
)
SELECT
  o.name,
  o.bucket_id,
  o.owner,
  m.chat_id,
  m.workspace_id,
  CASE
    WHEN COALESCE(o.metadata->>'size', '') ~ '^[0-9]+$'
      THEN (o.metadata->>'size')::bigint
    ELSE 0
  END
FROM storage.objects o
LEFT JOIN LATERAL (
  SELECT
    cma.chat_id,
    COALESCE(cma.workspace_id, c.workspace_id) AS workspace_id
  FROM public.chat_media_access cma
  LEFT JOIN public.chats c ON c.id = cma.chat_id
  WHERE cma.object_path = o.name
  ORDER BY cma.created_at ASC
  LIMIT 1
) m ON TRUE
WHERE o.bucket_id = 'chat-media'
  AND o.owner IS NOT NULL
  AND COALESCE(o.is_delete_marker, FALSE) = FALSE
ON CONFLICT (object_path) DO NOTHING;

-- ------------------------------------------------------------
-- C. Helpers
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.try_uuid(p_value TEXT)
RETURNS UUID
LANGUAGE plpgsql
IMMUTABLE
AS $$
BEGIN
  IF p_value IS NULL OR p_value = '' THEN
    RETURN NULL;
  END IF;
  RETURN p_value::uuid;
EXCEPTION
  WHEN invalid_text_representation THEN
    RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.per_user_chat_media_limit_bytes()
RETURNS BIGINT
LANGUAGE sql
IMMUTABLE
AS $$
  -- Safety cap for media in chats that are not attached to a workspace.
  SELECT 5::bigint * 1024 * 1024 * 1024;
$$;

-- ------------------------------------------------------------
-- D. Upload-time storage meter
--    Every chat-media object must be stored as:
--        <uploader-uuid>/<chat-uuid>/<filename>
--    The trigger derives the workspace from chats.workspace_id, verifies
--    membership, deduplicates by object path and enforces the quota while
--    holding a transaction-scoped advisory lock.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.meter_chat_media_upload()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_owner UUID;
  v_folders TEXT[];
  v_chat_id UUID;
  v_workspace_id UUID;
  v_size BIGINT;
  v_limit_gb BIGINT;
  v_limit_bytes BIGINT;
  v_used BIGINT;
  v_role TEXT;
BEGIN
  IF NEW.bucket_id IS DISTINCT FROM 'chat-media'
     OR COALESCE(NEW.is_delete_marker, FALSE) THEN
    RETURN NEW;
  END IF;

  v_owner := COALESCE(NEW.owner, public.try_uuid(NEW.owner_id), auth.uid());
  IF v_owner IS NULL THEN
    v_role := current_setting('request.jwt.claim.role', TRUE);
    IF v_role = 'service_role' THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Storage object owner is required'
      USING ERRCODE = '42501';
  END IF;

  v_folders := storage.foldername(NEW.name);
  IF array_length(v_folders, 1) IS NULL OR array_length(v_folders, 1) < 2 THEN
    RAISE EXCEPTION 'Chat media path must be <user>/<chat>/<file>'
      USING ERRCODE = '42501';
  END IF;

  IF v_folders[1] IS DISTINCT FROM v_owner::text THEN
    RAISE EXCEPTION 'Chat media path owner does not match uploader'
      USING ERRCODE = '42501';
  END IF;

  v_chat_id := public.try_uuid(v_folders[2]);
  IF v_chat_id IS NULL THEN
    RAISE EXCEPTION 'Chat media path must include a valid chat id'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.is_chat_member(v_chat_id, v_owner) THEN
    RAISE EXCEPTION 'Uploader is not a member of this chat'
      USING ERRCODE = '42501';
  END IF;

  SELECT c.workspace_id INTO v_workspace_id
  FROM public.chats c
  WHERE c.id = v_chat_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chat does not exist'
      USING ERRCODE = '42501';
  END IF;

  v_size := CASE
    WHEN COALESCE(NEW.metadata->>'size', '') ~ '^[0-9]+$'
      THEN (NEW.metadata->>'size')::bigint
    ELSE 0
  END;
  IF v_size <= 0 THEN
    RAISE EXCEPTION 'Chat media file size is missing or zero'
      USING ERRCODE = '22000';
  END IF;

  IF v_workspace_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('chat-media-workspace:' || v_workspace_id::text));

    SELECT public.get_workspace_plan_limit(v_workspace_id, 'storage_gb') INTO v_limit_gb;
    v_limit_bytes := CASE
      WHEN v_limit_gb >= 0 THEN v_limit_gb * 1024 * 1024 * 1024
      ELSE -1
    END;

    SELECT COALESCE(SUM(s.size_bytes), 0) INTO v_used
    FROM public.storage_object_metering s
    WHERE s.workspace_id = v_workspace_id
      AND s.object_path <> NEW.name;

    IF v_limit_bytes >= 0 AND v_used + v_size > v_limit_bytes THEN
      RAISE EXCEPTION 'Workspace storage limit reached'
        USING ERRCODE = '54000';
    END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtext('chat-media-user:' || v_owner::text));

    SELECT COALESCE(SUM(s.size_bytes), 0) INTO v_used
    FROM public.storage_object_metering s
    WHERE s.owner_id = v_owner
      AND s.object_path <> NEW.name;

    IF v_used + v_size > public.per_user_chat_media_limit_bytes() THEN
      RAISE EXCEPTION 'Personal storage limit reached'
        USING ERRCODE = '54000';
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' AND NEW.name IS DISTINCT FROM OLD.name THEN
    DELETE FROM public.storage_object_metering
    WHERE object_path = OLD.name
      AND bucket_id = 'chat-media';
  END IF;

  INSERT INTO public.storage_object_metering (
    object_path, bucket_id, owner_id, chat_id, workspace_id, size_bytes, updated_at
  )
  VALUES (
    NEW.name, NEW.bucket_id, v_owner, v_chat_id, v_workspace_id, v_size, NOW()
  )
  ON CONFLICT (object_path) DO UPDATE SET
    owner_id = EXCLUDED.owner_id,
    chat_id = EXCLUDED.chat_id,
    workspace_id = COALESCE(EXCLUDED.workspace_id, public.storage_object_metering.workspace_id),
    size_bytes = EXCLUDED.size_bytes,
    updated_at = NOW();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS chat_media_meter_upload ON storage.objects;
CREATE TRIGGER chat_media_meter_upload
  BEFORE INSERT OR UPDATE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.meter_chat_media_upload();

CREATE OR REPLACE FUNCTION public.unmeter_chat_media_upload()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF OLD.bucket_id = 'chat-media' THEN
    DELETE FROM public.storage_object_metering WHERE object_path = OLD.name;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS chat_media_unmeter_upload ON storage.objects;
CREATE TRIGGER chat_media_unmeter_upload
  AFTER DELETE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.unmeter_chat_media_upload();

-- ------------------------------------------------------------
-- E. Quota RPCs
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_chat_storage_quota(p_chat_id UUID, p_bytes BIGINT)
RETURNS TABLE (allowed BOOLEAN, used_bytes BIGINT, limit_bytes BIGINT, workspace_id UUID)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_workspace_id UUID;
  v_limit_gb BIGINT;
  v_limit_bytes BIGINT;
  v_used BIGINT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_chat_member(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;

  SELECT c.workspace_id INTO v_workspace_id
  FROM public.chats c
  WHERE c.id = p_chat_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chat does not exist';
  END IF;

  IF v_workspace_id IS NOT NULL THEN
    SELECT public.get_workspace_plan_limit(v_workspace_id, 'storage_gb') INTO v_limit_gb;
    v_limit_bytes := CASE
      WHEN v_limit_gb >= 0 THEN v_limit_gb * 1024 * 1024 * 1024
      ELSE -1
    END;
    SELECT COALESCE(SUM(size_bytes), 0) INTO v_used
    FROM public.storage_object_metering
    WHERE workspace_id = v_workspace_id;
  ELSE
    v_limit_bytes := public.per_user_chat_media_limit_bytes();
    SELECT COALESCE(SUM(size_bytes), 0) INTO v_used
    FROM public.storage_object_metering
    WHERE owner_id = auth.uid();
  END IF;

  RETURN QUERY SELECT
    (v_limit_bytes < 0 OR v_used + GREATEST(0, COALESCE(p_bytes, 0)) <= v_limit_bytes),
    v_used,
    v_limit_bytes,
    v_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.check_chat_storage_quota(UUID, BIGINT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_chat_storage_quota(UUID, BIGINT) TO authenticated;

CREATE OR REPLACE FUNCTION public.check_storage_quota(p_workspace_id UUID, p_bytes BIGINT)
RETURNS TABLE (allowed BOOLEAN, used_bytes BIGINT, limit_bytes BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit_gb BIGINT;
  v_limit_bytes BIGINT;
  v_used BIGINT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_workspace_member(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a workspace member';
  END IF;

  SELECT public.get_workspace_plan_limit(p_workspace_id, 'storage_gb') INTO v_limit_gb;
  v_limit_bytes := CASE
    WHEN v_limit_gb >= 0 THEN v_limit_gb * 1024 * 1024 * 1024
    ELSE -1
  END;
  SELECT COALESCE(SUM(size_bytes), 0) INTO v_used
  FROM public.storage_object_metering
  WHERE workspace_id = p_workspace_id;

  RETURN QUERY SELECT
    (v_limit_bytes < 0 OR v_used + GREATEST(0, COALESCE(p_bytes, 0)) <= v_limit_bytes),
    v_used,
    v_limit_bytes;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_workspace_storage_usage(p_workspace_id UUID)
RETURNS TABLE (used_bytes BIGINT, limit_bytes BIGINT)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_limit_gb BIGINT;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_workspace_member(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a workspace member';
  END IF;
  SELECT public.get_workspace_plan_limit(p_workspace_id, 'storage_gb') INTO v_limit_gb;
  RETURN QUERY
  SELECT
    COALESCE((SELECT SUM(size_bytes) FROM public.storage_object_metering WHERE workspace_id = p_workspace_id), 0),
    CASE WHEN v_limit_gb >= 0 THEN v_limit_gb * 1024 * 1024 * 1024 ELSE -1 END;
END;
$$;

REVOKE ALL ON FUNCTION public.check_storage_quota(UUID, BIGINT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_workspace_storage_usage(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.check_storage_quota(UUID, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_workspace_storage_usage(UUID) TO authenticated;

-- Server-derived registration. The old p_workspace_id argument stays for
-- client compatibility but is intentionally ignored.
CREATE OR REPLACE FUNCTION public.register_chat_media(
  p_object_path TEXT,
  p_chat_id UUID,
  p_workspace_id UUID DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_size BIGINT;
  v_owner UUID;
  v_workspace_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_object_path IS NULL OR p_object_path = '' THEN
    RAISE EXCEPTION 'Object path is required';
  END IF;
  IF NOT public.is_chat_member(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;

  SELECT c.workspace_id INTO v_workspace_id
  FROM public.chats c
  WHERE c.id = p_chat_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Chat does not exist';
  END IF;

  IF p_object_path !~ ('^' || auth.uid()::text || '/')
     AND NOT EXISTS (
       SELECT 1 FROM public.chat_media_access m
       WHERE m.object_path = p_object_path
         AND public.is_chat_member(m.chat_id, auth.uid())
     ) THEN
    RAISE EXCEPTION 'Object is not accessible to the caller';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('chat-media-object:' || p_object_path));

  SELECT
    o.owner,
    CASE
      WHEN COALESCE(o.metadata->>'size', '') ~ '^[0-9]+$'
        THEN (o.metadata->>'size')::bigint
      ELSE 0
    END
  INTO v_owner, v_size
  FROM storage.objects o
  WHERE o.bucket_id = 'chat-media'
    AND o.name = p_object_path
    AND COALESCE(o.is_delete_marker, FALSE) = FALSE;

  IF NOT FOUND OR v_size <= 0 OR v_owner IS NULL THEN
    RAISE EXCEPTION 'Upload the file before registering it';
  END IF;

  INSERT INTO public.storage_object_metering (
    object_path, bucket_id, owner_id, chat_id, workspace_id, size_bytes, updated_at
  )
  VALUES (p_object_path, 'chat-media', v_owner, p_chat_id, v_workspace_id, v_size, NOW())
  ON CONFLICT (object_path) DO UPDATE SET
    size_bytes = GREATEST(public.storage_object_metering.size_bytes, EXCLUDED.size_bytes),
    workspace_id = COALESCE(public.storage_object_metering.workspace_id, EXCLUDED.workspace_id),
    updated_at = NOW();

  INSERT INTO public.chat_media_access (object_path, chat_id, created_by, workspace_id, size_bytes)
  VALUES (p_object_path, p_chat_id, auth.uid(), v_workspace_id, v_size)
  ON CONFLICT (object_path, chat_id) DO UPDATE SET
    workspace_id = COALESCE(public.chat_media_access.workspace_id, EXCLUDED.workspace_id),
    size_bytes = GREATEST(public.chat_media_access.size_bytes, EXCLUDED.size_bytes);
END;
$$;

REVOKE ALL ON FUNCTION public.register_chat_media(TEXT, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_chat_media(TEXT, UUID, UUID) TO authenticated;

-- ------------------------------------------------------------
-- F. Stories: HTTPS URL validation and block filtering
--    The production table predates 202612120002 and uses media_url.
--    Add the current columns before touching policies/functions.
-- ------------------------------------------------------------
ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS content TEXT NOT NULL DEFAULT 'Статус';
ALTER TABLE public.stories
  ALTER COLUMN content DROP DEFAULT;
ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS background_color TEXT NOT NULL DEFAULT '#2AABEE';
ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE public.stories
  ALTER COLUMN expires_at SET DEFAULT (NOW() + INTERVAL '24 hours');
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stories' AND column_name = 'media_url'
  ) THEN
    EXECUTE 'ALTER TABLE public.stories ALTER COLUMN media_url DROP NOT NULL';
  END IF;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'stories' AND column_name = 'media_url'
  ) THEN
    EXECUTE $sql$
      UPDATE public.stories
      SET image_url = media_url
      WHERE image_url IS NULL
        AND media_url ~ '^https://'
        AND char_length(media_url) <= 2048
    $sql$;
  END IF;
END;
$$;

ALTER TABLE public.stories
  DROP CONSTRAINT IF EXISTS stories_content_length_check;
ALTER TABLE public.stories
  ADD CONSTRAINT stories_content_length_check
  CHECK (char_length(content) BETWEEN 1 AND 500);

UPDATE public.stories
SET image_url = NULL
WHERE image_url IS NOT NULL
  AND (image_url !~ '^https://' OR char_length(image_url) > 2048);

ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.stories
  DROP CONSTRAINT IF EXISTS stories_image_url_check;
ALTER TABLE public.stories
  ADD CONSTRAINT stories_image_url_check
  CHECK (image_url IS NULL OR (image_url ~ '^https://' AND char_length(image_url) <= 2048));

DROP POLICY IF EXISTS "Users can insert their own stories" ON public.stories;
CREATE POLICY "Users can insert their own stories" ON public.stories
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND expires_at > NOW()
    AND expires_at <= NOW() + INTERVAL '24 hours'
    AND legal_hold = FALSE
  );

-- Legacy production policies were permissive (view all / manageable-by-owner
-- ALL). Remove them or they OR with the block/expiry checks and defeat them.
DROP POLICY IF EXISTS "Stories viewable by authenticated" ON public.stories;
DROP POLICY IF EXISTS "Users can view all stories" ON public.stories;
DROP POLICY IF EXISTS "Stories manageable by owner" ON public.stories;
DROP POLICY IF EXISTS "Users can create their own stories" ON public.stories;
DROP POLICY IF EXISTS "Active stories are visible to authenticated users" ON public.stories;
DROP POLICY IF EXISTS "stories_select" ON public.stories;

CREATE POLICY "stories_select" ON public.stories
  FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      expires_at > NOW()
      AND public.shares_chat_with(user_id)
      AND NOT EXISTS (
        SELECT 1 FROM public.blocked_users b
        WHERE (b.user_id = auth.uid() AND b.blocked_id = stories.user_id)
           OR (b.user_id = stories.user_id AND b.blocked_id = auth.uid())
      )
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
        AND NOT EXISTS (
          SELECT 1 FROM public.blocked_users b
          WHERE (b.user_id = auth.uid() AND b.blocked_id = s.user_id)
             OR (b.user_id = s.user_id AND b.blocked_id = auth.uid())
        )
    )
  );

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
    COALESCE(p.full_name, p.username, 'РџРѕР»СЊР·РѕРІР°С‚РµР»СЊ') AS author_name,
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
    AND NOT EXISTS (
      SELECT 1 FROM public.blocked_users b
      WHERE (b.user_id = auth.uid() AND b.blocked_id = s.user_id)
         OR (b.user_id = s.user_id AND b.blocked_id = auth.uid())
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
      AND NOT EXISTS (
        SELECT 1 FROM public.blocked_users b
        WHERE (b.user_id = v_viewer AND b.blocked_id = s.user_id)
           OR (b.user_id = s.user_id AND b.blocked_id = v_viewer)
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

-- ------------------------------------------------------------
-- G. Scheduled channel posts: only the author may edit content/time;
--    another admin may only cancel. Legal holds are immutable.
-- ------------------------------------------------------------
ALTER TABLE public.scheduled_channel_posts
  ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;

DROP POLICY IF EXISTS "Channel admins can schedule posts" ON public.scheduled_channel_posts;
CREATE POLICY "Channel admins can schedule posts" ON public.scheduled_channel_posts
  FOR INSERT TO authenticated
  WITH CHECK (
    author_id = auth.uid()
    AND status = 'pending'
    AND sent_message_id IS NULL
    AND legal_hold = FALSE
    AND public.is_chat_admin(chat_id, auth.uid())
    AND EXISTS (
      SELECT 1
      FROM public.chats c
      WHERE c.id = scheduled_channel_posts.chat_id
        AND c.type::text = 'channel'
    )
  );

CREATE OR REPLACE FUNCTION public.scheduled_channel_posts_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.chat_id IS DISTINCT FROM OLD.chat_id
       OR NEW.author_id IS DISTINCT FROM OLD.author_id
       OR NEW.created_at IS DISTINCT FROM OLD.created_at
       OR NEW.sent_message_id IS DISTINCT FROM OLD.sent_message_id
       OR NEW.legal_hold IS DISTINCT FROM OLD.legal_hold THEN
      RAISE EXCEPTION 'Scheduled post identity fields are immutable'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.status IS DISTINCT FROM 'pending' THEN
      RAISE EXCEPTION 'Only pending scheduled posts can be changed'
        USING ERRCODE = '42501';
    END IF;

    IF NEW.status NOT IN ('pending', 'canceled') THEN
      RAISE EXCEPTION 'Clients may only cancel a pending scheduled post'
        USING ERRCODE = '42501';
    END IF;

    IF OLD.author_id IS DISTINCT FROM auth.uid() THEN
      IF NEW.status IS DISTINCT FROM 'canceled'
         OR NEW.content IS DISTINCT FROM OLD.content
         OR NEW.publish_at IS DISTINCT FROM OLD.publish_at THEN
        RAISE EXCEPTION 'Only the author can edit a scheduled post; other admins may cancel it'
          USING ERRCODE = '42501';
      END IF;
    END IF;
  END IF;

  NEW.updated_at := timezone('utc'::text, now());
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.publish_due_scheduled_posts()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_post RECORD;
  v_message_id UUID;
  v_published INTEGER := 0;
BEGIN
  FOR v_post IN
    SELECT s.id, s.chat_id, s.author_id, s.content, s.publish_at
    FROM public.scheduled_channel_posts s
    JOIN public.chats c
      ON c.id = s.chat_id
     AND c.type::text = 'channel'
    JOIN public.chat_participants cp
      ON cp.chat_id = s.chat_id
     AND cp.user_id = s.author_id
    WHERE s.status = 'pending'
      AND s.publish_at <= now()
      AND s.legal_hold = FALSE
      AND (
        lower(COALESCE(c.settings->>'onlyAdminsCanSend', 'false')) <> 'true'
        OR cp.role::text IN ('admin', 'owner')
      )
    ORDER BY s.publish_at ASC, s.id ASC
    LIMIT 50
    FOR UPDATE OF s SKIP LOCKED
  LOOP
    BEGIN
      INSERT INTO public.messages (
        chat_id, sender_id, content, type, status, created_at
      )
      VALUES (
        v_post.chat_id, v_post.author_id, v_post.content, 'text', 'sent',
        timezone('utc'::text, now())
      )
      RETURNING id INTO v_message_id;

      UPDATE public.scheduled_channel_posts
      SET status = 'sent',
          sent_message_id = v_message_id,
          updated_at = timezone('utc'::text, now())
      WHERE id = v_post.id
        AND status = 'pending';

      v_published := v_published + 1;
    EXCEPTION
      WHEN OTHERS THEN
        RAISE WARNING 'publish_due_scheduled_posts: post % failed: %',
          v_post.id, SQLERRM;
    END;
  END LOOP;

  RETURN v_published;
END;
$$;

REVOKE ALL ON FUNCTION public.publish_due_scheduled_posts() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------
-- H. Retention: legal holds + closure/update times
-- ------------------------------------------------------------
ALTER TABLE public.user_reports
  ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.workspace_audit_log
  ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.stories
  ADD COLUMN IF NOT EXISTS legal_hold BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.cleanup_expired_stories()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.stories
  WHERE expires_at < now() - INTERVAL '7 days'
    AND legal_hold = FALSE;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_old_reports()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.user_reports
  WHERE status IN ('resolved', 'dismissed')
    AND legal_hold = FALSE
    AND COALESCE(reviewed_at, created_at) < now() - INTERVAL '365 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_old_audit_log()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.workspace_audit_log
  WHERE created_at < now() - INTERVAL '365 days'
    AND legal_hold = FALSE;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

CREATE OR REPLACE FUNCTION public.cleanup_old_scheduled_posts()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted INTEGER := 0;
BEGIN
  DELETE FROM public.scheduled_channel_posts
  WHERE status IN ('sent', 'canceled')
    AND legal_hold = FALSE
    AND COALESCE(updated_at, created_at) < now() - INTERVAL '90 days';
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_expired_stories() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_old_reports() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_old_audit_log() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_old_scheduled_posts() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_expired_stories() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_reports() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_audit_log() TO service_role;
GRANT EXECUTE ON FUNCTION public.cleanup_old_scheduled_posts() TO service_role;

-- ------------------------------------------------------------
-- I. Key backup KDF defaults
-- ------------------------------------------------------------
ALTER TABLE public.key_backups
  ALTER COLUMN kdf_iterations SET DEFAULT 600000;

ALTER TABLE public.key_backups
  DROP CONSTRAINT IF EXISTS key_backups_kdf_iterations_check;
ALTER TABLE public.key_backups
  ADD CONSTRAINT key_backups_kdf_iterations_check
  CHECK (kdf_iterations BETWEEN 200000 AND 2000000);

COMMENT ON COLUMN public.key_backups.kdf_iterations IS
  'Client-side PBKDF2 iterations. New backups use 600000; older 200000 backups remain readable and should be replaced on next backup.';

NOTIFY pgrst, 'reload schema';

