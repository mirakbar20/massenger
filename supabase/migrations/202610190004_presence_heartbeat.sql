-- ============================================================
-- Presence heartbeat: make "online" real without exposing writes.
--
-- Clients still cannot write profiles.status/last_seen directly. They call
-- presence_heartbeat() while the app is active; get_presence() treats a user
-- as online only while the heartbeat is fresh. mark_presence_offline() is
-- called when the app backgrounds or the user signs out, and keeps the user
-- online if another session was active recently.
--
-- Idempotent. Run after 202610190003_profile_presence_hardening.sql.
-- ============================================================

-- Keep the legacy no-argument RPC working for older clients. It now marks the
-- caller online; a client that never sends another heartbeat goes offline
-- after the staleness window.
CREATE OR REPLACE FUNCTION public.touch_last_seen()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;

  UPDATE public.profiles
  SET status = 'online',
      last_seen = now()
  WHERE id = auth.uid();
END;
$$;

REVOKE ALL ON FUNCTION public.touch_last_seen() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_last_seen() FROM anon;
GRANT EXECUTE ON FUNCTION public.touch_last_seen() TO authenticated;

CREATE OR REPLACE FUNCTION public.presence_heartbeat(_session_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;

  UPDATE public.profiles
  SET status = 'online',
      last_seen = now()
  WHERE id = auth.uid();

  IF _session_id IS NOT NULL THEN
    UPDATE public.user_sessions
    SET last_active_at = now()
    WHERE id = _session_id
      AND user_id = auth.uid()
      AND revoked_at IS NULL;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.presence_heartbeat(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.presence_heartbeat(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.presence_heartbeat(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_presence_offline(_session_id uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Without a session id we cannot tell whether another device is active.
  -- Leave the profile to the staleness check instead of guessing.
  IF auth.uid() IS NULL OR _session_id IS NULL THEN RETURN; END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.user_sessions
    WHERE user_id = auth.uid()
      AND revoked_at IS NULL
      AND id <> _session_id
      AND last_active_at > now() - interval '2 minutes'
  ) THEN
    UPDATE public.profiles
    SET status = 'offline',
        last_seen = now()
    WHERE id = auth.uid();
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_presence_offline(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.mark_presence_offline(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.mark_presence_offline(uuid) TO authenticated;

-- Presence is online only while the heartbeat is fresh. This also covers
-- force-killed apps and dropped connections that never call mark_offline.
CREATE OR REPLACE FUNCTION public.get_presence(user_ids uuid[])
RETURNS TABLE(
  user_id uuid,
  can_see boolean,
  status text,
  last_seen timestamptz
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH allowed AS (
    SELECT
      p.id,
      p.status,
      p.last_seen,
      CASE
        WHEN p.id = auth.uid() THEN true
        WHEN COALESCE(p.privacy_settings->>'lastSeen', 'all') = 'all' THEN true
        WHEN COALESCE(p.privacy_settings->>'lastSeen', 'all') = 'contacts' THEN EXISTS (
          SELECT 1
          FROM public.contacts c
          WHERE c.user_id = p.id
            AND c.contact_id = auth.uid()
        )
        ELSE false
      END AS can_see
    FROM public.profiles p
    WHERE p.id = ANY(user_ids)
  )
  SELECT
    a.id AS user_id,
    a.can_see,
    CASE
      WHEN NOT a.can_see THEN NULL
      WHEN a.status = 'online'
        AND a.last_seen > now() - interval '2 minutes' THEN 'online'
      ELSE 'offline'
    END AS status,
    CASE WHEN a.can_see THEN a.last_seen ELSE NULL END AS last_seen
  FROM allowed a;
$$;

REVOKE ALL ON FUNCTION public.get_presence(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_presence(uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_presence(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.presence_heartbeat(uuid) IS
  'Marks auth.uid() online and refreshes the optional device-session row.';
COMMENT ON FUNCTION public.mark_presence_offline(uuid) IS
  'Marks auth.uid() offline unless another device sent a heartbeat in the last 2 minutes.';
COMMENT ON FUNCTION public.get_presence(uuid[]) IS
  'Privacy-aware presence. Returns NULL details when not allowed; online requires a heartbeat in the last 2 minutes.';

NOTIFY pgrst, 'reload schema';
