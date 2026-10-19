-- ============================================================
-- Presence hardening: hide profiles.status/last_seen from clients.
--
-- The previous implementation only asked the UI to respect the owner's
-- lastSeen rule; a modified client could still read both columns directly.
-- Column-level grants are now the hard boundary. Presence is available only
-- through public.get_presence(), which evaluates the rule with the owner's
-- contact list and returns NULL details when the viewer is not allowed.
--
-- Idempotent. Safe to run after 202610190001_presence_visibility.sql.
-- ============================================================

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
    CASE WHEN a.can_see THEN a.status ELSE NULL END AS status,
    CASE WHEN a.can_see THEN a.last_seen ELSE NULL END AS last_seen
  FROM allowed a;
$$;

REVOKE ALL ON FUNCTION public.get_presence(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_presence(uuid[]) FROM anon;
GRANT EXECUTE ON FUNCTION public.get_presence(uuid[]) TO authenticated;

COMMENT ON FUNCTION public.get_presence(uuid[]) IS
  'Privacy-aware presence. Returns status/last_seen only when auth.uid() may see them; otherwise NULL details.';

-- Supabase's default table ACL granted SELECT/UPDATE on every profiles column
-- to anon/authenticated. A column-level REVOKE cannot override a table-wide
-- grant, so replace the table grants with explicit safe-column grants.
REVOKE SELECT, UPDATE ON public.profiles FROM anon, authenticated;

GRANT SELECT (
  id,
  username,
  avatar_url,
  is_premium,
  is_bot,
  ui_preferences,
  cover_url,
  bio,
  rich_status,
  privacy_settings,
  updated_at,
  full_name,
  birthday,
  default_wallpaper,
  public_key,
  phone
) ON public.profiles TO anon, authenticated;

-- Keep every existing client-side profile write working; only presence
-- columns are left out. (id is granted for compatibility, RLS still limits
-- writes to the caller's own row.)
GRANT UPDATE (
  id,
  username,
  avatar_url,
  is_premium,
  is_bot,
  ui_preferences,
  cover_url,
  bio,
  rich_status,
  privacy_settings,
  updated_at,
  full_name,
  birthday,
  default_wallpaper,
  public_key,
  phone
) ON public.profiles TO anon, authenticated;

COMMENT ON COLUMN public.profiles.status IS
  'Presence status. Clients must use get_presence(); direct client access is revoked.';
COMMENT ON COLUMN public.profiles.last_seen IS
  'Presence timestamp. Clients must use get_presence(); direct client access is revoked.';

-- Make the new RPC visible to PostgREST immediately.
NOTIFY pgrst, 'reload schema';
