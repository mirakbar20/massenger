-- ============================================================
-- Storage metering and quota — 2026-12-12
-- New uploads record the active workspace and object size. Old mappings
-- (workspace_id NULL) remain readable but are not metered.
-- ============================================================
ALTER TABLE public.chat_media_access
  ADD COLUMN IF NOT EXISTS workspace_id UUID REFERENCES public.workspaces(id) ON DELETE SET NULL;
ALTER TABLE public.chat_media_access
  ADD COLUMN IF NOT EXISTS size_bytes BIGINT NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS chat_media_access_workspace_idx
  ON public.chat_media_access (workspace_id);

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
  v_limit_bytes := CASE WHEN v_limit_gb >= 0 THEN v_limit_gb * 1024 * 1024 * 1024 ELSE -1 END;
  SELECT COALESCE(SUM(size_bytes), 0) INTO v_used
  FROM public.chat_media_access WHERE workspace_id = p_workspace_id;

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
    COALESCE((SELECT SUM(size_bytes) FROM public.chat_media_access WHERE workspace_id = p_workspace_id), 0),
    CASE WHEN v_limit_gb >= 0 THEN v_limit_gb * 1024 * 1024 * 1024 ELSE -1 END;
END;
$$;

REVOKE ALL ON FUNCTION public.check_storage_quota(UUID, BIGINT) FROM public, anon;
REVOKE ALL ON FUNCTION public.get_workspace_storage_usage(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.check_storage_quota(UUID, BIGINT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_workspace_storage_usage(UUID) TO authenticated;

DROP FUNCTION IF EXISTS public.register_chat_media(TEXT, UUID);
CREATE OR REPLACE FUNCTION public.register_chat_media(
  p_object_path TEXT,
  p_chat_id UUID,
  p_workspace_id UUID DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_size BIGINT := 0;
  v_limit_gb BIGINT;
  v_limit_bytes BIGINT;
  v_used BIGINT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_object_path IS NULL OR p_object_path = '' THEN
    RAISE EXCEPTION 'Object path is required';
  END IF;
  IF p_object_path !~ ('^' || auth.uid()::text || '/')
     AND NOT EXISTS (
       SELECT 1 FROM public.chat_media_access m
       WHERE m.object_path = p_object_path
         AND public.is_chat_member(m.chat_id, auth.uid())
     ) THEN
    RAISE EXCEPTION 'Object is not accessible to the caller';
  END IF;
  IF NOT public.is_chat_member(p_chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a chat member';
  END IF;
  IF p_workspace_id IS NOT NULL AND NOT public.is_workspace_member(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a workspace member';
  END IF;

  SELECT COALESCE((o.metadata->>'size')::bigint, 0)
    INTO v_size
  FROM storage.objects o
  WHERE o.bucket_id = 'chat-media' AND o.name = p_object_path;
  v_size := COALESCE(v_size, 0);

  IF p_workspace_id IS NOT NULL THEN
    SELECT public.get_workspace_plan_limit(p_workspace_id, 'storage_gb') INTO v_limit_gb;
    v_limit_bytes := CASE WHEN v_limit_gb >= 0 THEN v_limit_gb * 1024 * 1024 * 1024 ELSE -1 END;
    SELECT COALESCE(SUM(size_bytes), 0) INTO v_used
    FROM public.chat_media_access WHERE workspace_id = p_workspace_id;
    IF v_limit_bytes >= 0 AND v_used + v_size > v_limit_bytes THEN
      RAISE EXCEPTION 'Workspace storage limit reached';
    END IF;
  END IF;

  INSERT INTO public.chat_media_access (object_path, chat_id, created_by, workspace_id, size_bytes)
  VALUES (p_object_path, p_chat_id, auth.uid(), p_workspace_id, v_size)
  ON CONFLICT (object_path, chat_id) DO UPDATE SET
    workspace_id = COALESCE(EXCLUDED.workspace_id, public.chat_media_access.workspace_id),
    size_bytes = GREATEST(EXCLUDED.size_bytes, public.chat_media_access.size_bytes);
END;
$$;

REVOKE ALL ON FUNCTION public.register_chat_media(TEXT, UUID, UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.register_chat_media(TEXT, UUID, UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
