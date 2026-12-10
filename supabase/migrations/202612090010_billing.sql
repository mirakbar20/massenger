-- ============================================================
-- Billing foundation: plans, subscriptions, usage — 2026-12-10
-- Payments themselves are provider-agnostic; Stripe/local provider will
-- write subscription rows via service role.
-- ============================================================
CREATE TABLE IF NOT EXISTS public.plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_monthly NUMERIC(10,2) NOT NULL DEFAULT 0,
  limits JSONB NOT NULL DEFAULT '{}'::jsonb,
  features JSONB NOT NULL DEFAULT '[]'::jsonb,
  sort_order INTEGER NOT NULL DEFAULT 0
);

INSERT INTO public.plans (id, name, price_monthly, limits, features, sort_order) VALUES
  ('free', 'Free', 0, '{"integrations":3,"widgets":4,"ai_actions":100,"storage_gb":2,"members":10}'::jsonb,
   '["3 интеграции","100 AI-действий/мес","2 ГБ медиа","до 10 участников"]'::jsonb, 0),
  ('pro', 'Pro', 6, '{"integrations":10,"widgets":20,"ai_actions":1000,"storage_gb":50,"members":50}'::jsonb,
   '["10 интеграций","1 000 AI-действий/мес","50 ГБ медиа","до 50 участников"]'::jsonb, 1),
  ('business', 'Business', 12, '{"integrations":20,"widgets":50,"ai_actions":5000,"storage_gb":200,"members":500}'::jsonb,
   '["20 интеграций","5 000 AI-действий/мес","200 ГБ медиа","роли и аудит","SSO позже"]'::jsonb, 2)
ON CONFLICT (id) DO UPDATE SET
  name = EXCLUDED.name, price_monthly = EXCLUDED.price_monthly,
  limits = EXCLUDED.limits, features = EXCLUDED.features, sort_order = EXCLUDED.sort_order;

CREATE TABLE IF NOT EXISTS public.workspace_subscriptions (
  workspace_id UUID PRIMARY KEY REFERENCES public.workspaces(id) ON DELETE CASCADE,
  plan_id TEXT NOT NULL REFERENCES public.plans(id) DEFAULT 'free',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','trialing','past_due','canceled')),
  current_period_end TIMESTAMPTZ,
  provider TEXT,
  provider_customer_id TEXT,
  provider_subscription_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.usage_counters (
  workspace_id UUID NOT NULL REFERENCES public.workspaces(id) ON DELETE CASCADE,
  metric TEXT NOT NULL,
  period_start DATE NOT NULL DEFAULT (date_trunc('month', now()))::date,
  count BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, metric, period_start)
);

CREATE OR REPLACE FUNCTION public.ensure_workspace_subscription()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.workspace_subscriptions (workspace_id, plan_id)
  VALUES (NEW.id, 'free')
  ON CONFLICT (workspace_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS workspaces_default_subscription ON public.workspaces;
CREATE TRIGGER workspaces_default_subscription
  AFTER INSERT ON public.workspaces
  FOR EACH ROW EXECUTE FUNCTION public.ensure_workspace_subscription();

INSERT INTO public.workspace_subscriptions (workspace_id, plan_id)
SELECT id, 'free' FROM public.workspaces
ON CONFLICT (workspace_id) DO NOTHING;

ALTER TABLE public.plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.workspace_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "plans_read" ON public.plans;
CREATE POLICY "plans_read" ON public.plans FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "workspace_subscriptions_select" ON public.workspace_subscriptions;
CREATE POLICY "workspace_subscriptions_select" ON public.workspace_subscriptions
  FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

DROP POLICY IF EXISTS "usage_counters_select" ON public.usage_counters;
CREATE POLICY "usage_counters_select" ON public.usage_counters
  FOR SELECT TO authenticated USING (public.is_workspace_member(workspace_id, auth.uid()));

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
  JOIN public.plans p ON p.id = COALESCE(s.plan_id, 'free')
  WHERE w.id = p_workspace_id;
END;
$$;

REVOKE ALL ON FUNCTION public.get_workspace_billing(UUID) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.get_workspace_billing(UUID) TO authenticated;

NOTIFY pgrst, 'reload schema';
