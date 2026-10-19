-- ============================================================
-- Device/session registry for Settings → Sessions.
-- Supabase Auth owns refresh tokens; this table mirrors active devices so the
-- UI can list them and let a user revoke the others. Idempotent.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.user_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  device_info text,
  ip_address inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_active_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id
  ON public.user_sessions (user_id);

CREATE INDEX IF NOT EXISTS idx_user_sessions_active
  ON public.user_sessions (user_id)
  WHERE revoked_at IS NULL;

ALTER TABLE public.user_sessions ENABLE ROW LEVEL SECURITY;

-- The app reads rows directly and mutates them only through the
-- security-definer RPCs below.
REVOKE INSERT, UPDATE, DELETE ON public.user_sessions FROM anon, authenticated;
GRANT SELECT ON public.user_sessions TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_sessions'
      AND policyname = 'sessions_select_own'
  ) THEN
    CREATE POLICY "sessions_select_own"
      ON public.user_sessions FOR SELECT
      USING (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'user_sessions'
      AND policyname = 'sessions_insert_own'
  ) THEN
    CREATE POLICY "sessions_insert_own"
      ON public.user_sessions FOR INSERT
      WITH CHECK (user_id = auth.uid());
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.register_session(
  _device_info text,
  _user_agent text,
  _ip_address inet DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _sid uuid;
BEGIN
  IF auth.uid() IS NULL THEN RETURN NULL; END IF;

  -- Reuse the active row for the same device/browser instead of adding a new
  -- row on every app launch.
  SELECT id INTO _sid
  FROM public.user_sessions
  WHERE user_id = auth.uid()
    AND device_info = _device_info
    AND user_agent = _user_agent
    AND revoked_at IS NULL
  LIMIT 1;

  IF _sid IS NOT NULL THEN
    UPDATE public.user_sessions
    SET last_active_at = now(),
        ip_address = COALESCE(_ip_address, ip_address)
    WHERE id = _sid;
    RETURN _sid;
  END IF;

  INSERT INTO public.user_sessions (user_id, device_info, user_agent, ip_address)
  VALUES (auth.uid(), _device_info, _user_agent, _ip_address)
  RETURNING id INTO _sid;

  RETURN _sid;
END;
$$;

CREATE OR REPLACE FUNCTION public.revoke_session(_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;

  UPDATE public.user_sessions
  SET revoked_at = now()
  WHERE id = _session_id
    AND user_id = auth.uid();

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.register_session(text, text, inet) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_session(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.register_session(text, text, inet) TO authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_session(uuid) TO authenticated;
