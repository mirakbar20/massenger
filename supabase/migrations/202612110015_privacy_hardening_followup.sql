-- Privacy hardening follow-up — 2026-12-11
-- Remove the legacy 4-arg create_group_chat overload, which bypasses
-- groupInvites/privacy checks, and stop direct RPC execution of the
-- privacy helper.
DROP FUNCTION IF EXISTS public.create_group_chat(text, text, text, uuid[]);
REVOKE ALL ON FUNCTION public.user_allows_privacy(uuid, text) FROM public, anon, authenticated;
NOTIFY pgrst, 'reload schema';
