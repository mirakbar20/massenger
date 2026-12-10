-- ============================================================
-- Plan enforcement: AI usage and workspace member limits — 2026-12-10
-- ============================================================
CREATE OR REPLACE FUNCTION public.get_workspace_plan_limit(p_workspace_id UUID, p_metric TEXT)
RETURNS BIGINT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((p.limits->>p_metric)::bigint, -1)
  FROM public.workspaces w
  LEFT JOIN public.workspace_subscriptions s ON s.workspace_id = w.id
  JOIN public.plans p ON p.id = COALESCE(s.plan_id, 'free')
  WHERE w.id = p_workspace_id
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION public.consume_usage(
  p_workspace_id UUID,
  p_metric TEXT,
  p_amount INTEGER DEFAULT 1
)
RETURNS TABLE (allowed BOOLEAN, used BIGINT, limit_value BIGINT)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_limit BIGINT;
  v_used BIGINT;
  v_amount INTEGER := GREATEST(1, LEAST(COALESCE(p_amount, 1), 100));
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_workspace_member(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a workspace member';
  END IF;

  SELECT public.get_workspace_plan_limit(p_workspace_id, p_metric) INTO v_limit;
  SELECT COALESCE(count, 0) INTO v_used
  FROM public.usage_counters
  WHERE workspace_id = p_workspace_id
    AND metric = p_metric
    AND period_start = (date_trunc('month', now()))::date;

  v_used := COALESCE(v_used, 0);
  IF v_limit >= 0 AND v_used + v_amount > v_limit THEN
    RETURN QUERY SELECT false, v_used, v_limit;
    RETURN;
  END IF;

  INSERT INTO public.usage_counters (workspace_id, metric, period_start, count)
  VALUES (p_workspace_id, p_metric, (date_trunc('month', now()))::date, v_amount)
  ON CONFLICT (workspace_id, metric, period_start)
  DO UPDATE SET count = public.usage_counters.count + EXCLUDED.count;

  RETURN QUERY SELECT true, v_used + v_amount, v_limit;
END;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_plan_limit(UUID, TEXT) FROM public, anon;
REVOKE ALL ON FUNCTION public.consume_usage(UUID, TEXT, INTEGER) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_plan_limit(UUID, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.consume_usage(UUID, TEXT, INTEGER) TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_workspace_member_limit(p_workspace_id UUID)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_limit BIGINT; v_members BIGINT;
BEGIN
  SELECT public.get_workspace_plan_limit(p_workspace_id, 'members') INTO v_limit;
  SELECT count(*) INTO v_members FROM public.workspace_members WHERE workspace_id = p_workspace_id;
  IF v_limit >= 0 AND v_members >= v_limit THEN
    RAISE EXCEPTION 'Workspace member limit reached';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_workspace_invite(p_workspace_id UUID, p_role TEXT DEFAULT 'member')
RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_token UUID := gen_random_uuid(); v_role TEXT := COALESCE(p_role, 'member');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.is_workspace_admin(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Only workspace admins can invite';
  END IF;
  IF v_role NOT IN ('admin','member','guest') THEN v_role := 'member'; END IF;
  PERFORM public.enforce_workspace_member_limit(p_workspace_id);
  INSERT INTO public.workspace_invites (workspace_id, token, role, created_by)
  VALUES (p_workspace_id, v_token, v_role, auth.uid());
  RETURN v_token;
END;
$$;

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
  END IF;
  INSERT INTO public.workspace_members (workspace_id, user_id, role)
  VALUES (v_invite.workspace_id, auth.uid(), v_invite.role)
  ON CONFLICT (workspace_id, user_id) DO NOTHING;
  UPDATE public.workspace_invites SET uses = uses + 1 WHERE id = v_invite.id;
  RETURN v_invite.workspace_id;
END;
$$;

NOTIFY pgrst, 'reload schema';
