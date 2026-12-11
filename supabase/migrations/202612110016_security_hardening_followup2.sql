-- ============================================================
-- Security hardening follow-up 2 — 2026-12-11
-- Fixes: group invite consent on direct inserts, channel admin deletion,
-- fabricated report statuses, call membership/privacy, DM settings,
-- invite use counting, plan status gating, webhook event storage.
-- ============================================================
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS auto_delete_interval INTEGER;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS is_channel BOOLEAN DEFAULT FALSE;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS channel_description TEXT;
ALTER TABLE public.chats ADD COLUMN IF NOT EXISTS channel_subscribers_count INTEGER DEFAULT 0;

-- 1. Direct participant inserts must respect groupInvites.
CREATE OR REPLACE FUNCTION public.chat_participants_insert_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NEW.role <> 'member'
     AND EXISTS (SELECT 1 FROM public.chat_participants WHERE chat_id = NEW.chat_id)
     AND NOT public.is_chat_admin(NEW.chat_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only chat admins can add non-member participants';
  END IF;

  IF auth.uid() IS NOT NULL
     AND NEW.user_id <> auth.uid()
     AND EXISTS (
       SELECT 1 FROM public.chats c
       WHERE c.id = NEW.chat_id AND c.type::text = 'group'
     )
     AND NOT public.user_allows_privacy(NEW.user_id, 'groupInvites') THEN
    RAISE EXCEPTION 'User does not accept group invites';
  END IF;

  RETURN NEW;
END;
$$;

-- 2. Channel admins cannot be deleted directly (RPCs already guard).
CREATE OR REPLACE FUNCTION public.chat_participants_protect_channel_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR pg_trigger_depth() > 0 THEN
    RETURN OLD;
  END IF;
  IF OLD.role IN ('admin', 'owner')
     AND EXISTS (
       SELECT 1 FROM public.chats c
       WHERE c.id = OLD.chat_id AND c.type::text = 'channel'
     ) THEN
    RAISE EXCEPTION 'Channel admins cannot be removed directly';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS chat_participants_protect_channel_admin ON public.chat_participants;
CREATE TRIGGER chat_participants_protect_channel_admin
  BEFORE DELETE ON public.chat_participants
  FOR EACH ROW EXECUTE FUNCTION public.chat_participants_protect_channel_admin();

-- 3. A reporter cannot fabricate a resolved/dismissed moderation record.
CREATE OR REPLACE FUNCTION public.user_reports_guard_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.status := 'open';
  NEW.reviewed_at := NULL;
  NEW.reviewed_by := NULL;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS user_reports_guard_insert ON public.user_reports;
CREATE TRIGGER user_reports_guard_insert
  BEFORE INSERT ON public.user_reports
  FOR EACH ROW EXECUTE FUNCTION public.user_reports_guard_insert();

-- 4. Calls require chat membership, caller identity, and every DM
--    participant's whoCanCall consent.
CREATE OR REPLACE FUNCTION public.enforce_call_privacy()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_other UUID;
BEGIN
  IF NEW.chat_id IS NULL THEN RETURN NEW; END IF;

  IF auth.uid() IS NOT NULL THEN
    IF NEW.caller_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Caller must match the authenticated user';
    END IF;
    IF NOT public.is_chat_member(NEW.chat_id, auth.uid()) THEN
      RAISE EXCEPTION 'Not a chat member';
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.chats WHERE id = NEW.chat_id AND type = 'dm') THEN
    FOR v_other IN
      SELECT cp.user_id
      FROM public.chat_participants cp
      WHERE cp.chat_id = NEW.chat_id
        AND cp.user_id <> COALESCE(NEW.caller_id, auth.uid())
    LOOP
      IF NOT public.user_allows_privacy(v_other, 'whoCanCall') THEN
        RAISE EXCEPTION 'User does not accept calls';
      END IF;
    END LOOP;
  END IF;

  RETURN NEW;
END;
$$;

-- 5. DM settings/encryption cannot be changed by a participant directly.
CREATE OR REPLACE FUNCTION public.chats_protect_admin_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF OLD.type IN ('group', 'channel')
     AND NOT public.is_chat_admin(OLD.id, auth.uid())
     AND (
       NEW.type IS DISTINCT FROM OLD.type
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.username IS DISTINCT FROM OLD.username
       OR NEW.avatar_url IS DISTINCT FROM OLD.avatar_url
       OR NEW.description IS DISTINCT FROM OLD.description
       OR NEW.settings IS DISTINCT FROM OLD.settings
       OR NEW.pinned_message_id IS DISTINCT FROM OLD.pinned_message_id
       OR NEW.is_encrypted IS DISTINCT FROM OLD.is_encrypted
     ) THEN
    RAISE EXCEPTION 'Only chat admins can change channel/group settings'
      USING ERRCODE = '42501';
  END IF;

  IF OLD.type = 'dm'
     AND (
       NEW.type IS DISTINCT FROM OLD.type
       OR NEW.settings IS DISTINCT FROM OLD.settings
       OR NEW.is_encrypted IS DISTINCT FROM OLD.is_encrypted
     ) THEN
    RAISE EXCEPTION 'DM settings are managed by the server'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

-- 6. Invite uses are counted only when a membership is actually created.
CREATE OR REPLACE FUNCTION public.join_workspace_by_invite(p_token UUID)
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_invite public.workspace_invites%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v_invite FROM public.workspace_invites WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Invite not found'; END IF;
  IF v_invite.revoked OR v_invite.expires_at < NOW() OR v_invite.uses >= v_invite.max_uses THEN
    RAISE EXCEPTION 'Invite expired';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.workspace_members
    WHERE workspace_id = v_invite.workspace_id AND user_id = auth.uid()
  ) THEN
    PERFORM public.enforce_workspace_member_limit(v_invite.workspace_id);
    INSERT INTO public.workspace_members (workspace_id, user_id, role)
    VALUES (v_invite.workspace_id, auth.uid(), v_invite.role)
    ON CONFLICT (workspace_id, user_id) DO NOTHING;
    IF FOUND THEN
      UPDATE public.workspace_invites SET uses = uses + 1 WHERE id = v_invite.id;
    END IF;
  END IF;

  RETURN v_invite.workspace_id;
END;
$$;

-- 7. Only active/trialing subscriptions get paid plan limits.
CREATE OR REPLACE FUNCTION public.get_workspace_plan_limit(p_workspace_id UUID, p_metric TEXT)
RETURNS BIGINT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((p.limits->>p_metric)::bigint, -1)
  FROM public.workspaces w
  LEFT JOIN public.workspace_subscriptions s ON s.workspace_id = w.id
  JOIN public.plans p ON p.id = CASE
    WHEN COALESCE(s.status, 'active') IN ('active','trialing') THEN COALESCE(s.plan_id, 'free')
    ELSE 'free'
  END
  WHERE w.id = p_workspace_id
  LIMIT 1
$$;

-- 8. Webhook dedupe/order storage.
CREATE TABLE IF NOT EXISTS public.billing_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  event_created BIGINT NOT NULL DEFAULT 0,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.workspace_subscriptions
  ADD COLUMN IF NOT EXISTS last_event_created BIGINT NOT NULL DEFAULT 0;
REVOKE ALL ON public.billing_webhook_events FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
