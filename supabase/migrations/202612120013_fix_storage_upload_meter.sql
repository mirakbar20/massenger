-- ============================================================
-- 202612120013_fix_storage_upload_meter.sql
-- Storage API inserts the storage.objects row before it has a numeric
-- metadata.size, so the upload-time trigger must not abort with 22000.
-- Allow a zero-sized placeholder on INSERT; the same trigger runs again on
-- UPDATE and enforces the real size when Storage writes it.
-- ============================================================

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
  -- Storage API may fill metadata.size after the initial INSERT. A later
  -- UPDATE re-enters this trigger and enforces the real quota.
  IF v_size = 0 AND TG_OP = 'INSERT' THEN
    v_size := 0;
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

    IF v_size > 0 AND v_limit_bytes >= 0 AND v_used + v_size > v_limit_bytes THEN
      RAISE EXCEPTION 'Workspace storage limit reached'
        USING ERRCODE = '54000';
    END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtext('chat-media-user:' || v_owner::text));

    SELECT COALESCE(SUM(s.size_bytes), 0) INTO v_used
    FROM public.storage_object_metering s
    WHERE s.owner_id = v_owner
      AND s.object_path <> NEW.name;

    IF v_size > 0 AND v_used + v_size > public.per_user_chat_media_limit_bytes() THEN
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
    size_bytes = GREATEST(public.storage_object_metering.size_bytes, EXCLUDED.size_bytes),
    updated_at = NOW();

  RETURN NEW;
END;
$$;
