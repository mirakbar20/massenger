-- ============================================================
-- Private contact fields — 2026-12-09
-- Phone and birthday are personal data and must not be readable by every
-- authenticated user. Public profiles keep id/username/name/avatar/bio/etc.
-- The owner reads their own values through a SECURITY DEFINER RPC.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_my_private_profile()
RETURNS TABLE (phone TEXT, birthday TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p.phone, p.birthday
  FROM public.profiles p
  WHERE p.id = auth.uid()
$$;

REVOKE ALL ON FUNCTION public.get_my_private_profile() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_my_private_profile() TO authenticated;

REVOKE SELECT (phone, birthday) ON public.profiles FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';

-- Verification:
--   select has_column_privilege('authenticated','public.profiles','phone','select');
--   select has_column_privilege('authenticated','public.profiles','birthday','select');
--   -- both expected: false
