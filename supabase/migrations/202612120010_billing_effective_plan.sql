-- ============================================================
-- 202612120010_billing_effective_plan.sql
-- Make the billing display use the same status rule as enforcement.
-- A workspace in past_due/unpaid/paused must see Free limits, not the
-- purchased plan's limits. Also hide provider identifiers from non-admins.
-- ============================================================

CREATE OR REPLACE FUNCTION public.get_workspace_billing(p_workspace_id UUID)
RETURNS TABLE (
  plan_id TEXT,
  plan_name TEXT,
  price_monthly NUMERIC,
  limits JSONB,
  features JSONB,
  status TEXT,
  current_period_end TIMESTAMPTZ,
  usage JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_workspace_member(p_workspace_id, auth.uid()) THEN
    RAISE EXCEPTION 'Not a workspace member';
  END IF;

  RETURN QUERY
  SELECT
    p.id,
    p.name,
    p.price_monthly,
    p.limits,
    p.features,
    COALESCE(s.status, 'active'),
    s.current_period_end,
    COALESCE(
      (SELECT jsonb_object_agg(u.metric, u.count)
       FROM public.usage_counters u
       WHERE u.workspace_id = p_workspace_id
         AND u.period_start = (date_trunc('month', now()))::date),
      '{}'::jsonb
    )
  FROM public.workspaces w
  LEFT JOIN public.workspace_subscriptions s ON s.workspace_id = w.id
  JOIN public.plans p ON p.id = CASE
    WHEN COALESCE(s.status, 'active') IN ('active', 'trialing')
      THEN COALESCE(s.plan_id, 'free')
    ELSE 'free'
  END
  WHERE w.id = p_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_billing(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_billing(UUID) TO authenticated;

DROP POLICY IF EXISTS "workspace_subscriptions_select" ON public.workspace_subscriptions;
CREATE POLICY "workspace_subscriptions_select" ON public.workspace_subscriptions
  FOR SELECT TO authenticated
  USING (public.is_workspace_admin(workspace_id, auth.uid()));

NOTIFY pgrst, 'reload schema';
