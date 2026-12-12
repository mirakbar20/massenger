-- ============================================================
-- Encrypted E2EE key backup — 2026-12-12
-- Stores only client-side encrypted private key material.
-- The backup passphrase never reaches the database; salt/IV are
-- generated on the device and every column is opaque ciphertext.
-- ============================================================

CREATE TABLE IF NOT EXISTS public.key_backups (
  user_id UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  encrypted_private_key TEXT NOT NULL,
  salt TEXT NOT NULL,
  iv TEXT NOT NULL,
  kdf_iterations INTEGER NOT NULL DEFAULT 200000
    CHECK (kdf_iterations >= 200000),
  version INTEGER NOT NULL DEFAULT 1
    CHECK (version >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.key_backups ENABLE ROW LEVEL SECURITY;

-- Owner-only access. A user may have exactly one backup row.
DROP POLICY IF EXISTS "key_backups_select_own" ON public.key_backups;
CREATE POLICY "key_backups_select_own" ON public.key_backups
  FOR SELECT TO authenticated
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "key_backups_insert_own" ON public.key_backups;
CREATE POLICY "key_backups_insert_own" ON public.key_backups
  FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "key_backups_update_own" ON public.key_backups;
CREATE POLICY "key_backups_update_own" ON public.key_backups
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "key_backups_delete_own" ON public.key_backups;
CREATE POLICY "key_backups_delete_own" ON public.key_backups
  FOR DELETE TO authenticated
  USING (user_id = auth.uid());

-- Defense in depth: anonymous requests cannot touch the table at all, and
-- authenticated sessions get only the four DML verbs the client needs.
REVOKE ALL ON TABLE public.key_backups FROM public, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.key_backups TO authenticated;

-- Keep updated_at server-authoritative so "last backup" is trustworthy even
-- if a client clock is wrong or the field is omitted from an upsert.
CREATE OR REPLACE FUNCTION public.set_key_backup_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS key_backups_set_updated_at ON public.key_backups;
CREATE TRIGGER key_backups_set_updated_at
  BEFORE UPDATE ON public.key_backups
  FOR EACH ROW
  EXECUTE FUNCTION public.set_key_backup_updated_at();

NOTIFY pgrst, 'reload schema';
