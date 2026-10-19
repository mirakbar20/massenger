-- ============================================================
-- Presence privacy: decide per-viewer whether profile.status/last_seen
-- may be shown. The client still fetches profiles, but this function is the
-- authoritative check for the "contacts" rule (owner's contact list), which
-- cannot be evaluated from the viewer's RLS-protected contacts rows.
-- Idempotent.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_presence_visibility(user_ids uuid[])
RETURNS TABLE(user_id uuid, can_see boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id AS user_id,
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
  WHERE p.id = ANY(user_ids);
$$;

REVOKE ALL ON FUNCTION public.get_presence_visibility(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_presence_visibility(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.get_presence_visibility(uuid[]) IS
  'Returns whether auth.uid() may see presence for each requested profile, honoring lastSeen=all|contacts|none.';
