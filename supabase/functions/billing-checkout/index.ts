import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

const STRIPE_CHECKOUT_URL = 'https://api.stripe.com/v1/checkout/sessions';
const PROVIDER_NOT_CONFIGURED = 'Billing provider is not configured';

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

const normalizePlanId = (value: unknown): string =>
  typeof value === 'string' ? value.trim().toLowerCase() : '';

const priceEnvName = (planId: string) =>
  `STRIPE_PRICE_${planId.replace(/[^a-z0-9]/g, '_').toUpperCase()}`;

const fetchWithTimeout = async (url: string, init: RequestInit, ms: number) => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = req.headers.get('Authorization');

  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return json({ error: 'Server configuration is incomplete' }, 503);
  }
  if (!authorization) {
    return json({ error: 'Unauthorized' }, 401);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
  });

  const { data: { user }, error: authError } = await userClient.auth.getUser();
  if (authError || !user) return json({ error: 'Unauthorized' }, 401);

  const body = await req.json().catch(() => null);
  const workspaceId = body?.workspaceId;
  const planId = normalizePlanId(body?.planId);

  if (!isUuid(workspaceId) || !/^[a-z0-9_-]{1,40}$/.test(planId)) {
    return json({ error: 'workspaceId must be a UUID and planId must be a valid plan id' }, 400);
  }

  const { data: isAdmin, error: adminError } = await userClient.rpc('is_workspace_admin', {
    p_workspace_id: workspaceId,
    p_user_id: user.id,
  });
  if (adminError) {
    console.error('[billing-checkout] admin check failed:', adminError.code ?? 'unknown');
    return json({ error: 'Unable to verify workspace access' }, 500);
  }
  if (!isAdmin) {
    return json({ error: 'Only workspace admins can start checkout' }, 403);
  }

  const { data: plan, error: planError } = await userClient
    .from('plans')
    .select('id')
    .eq('id', planId)
    .maybeSingle();
  if (planError) {
    console.error('[billing-checkout] plan lookup failed:', planError.code ?? 'unknown');
    return json({ error: 'Unable to start checkout' }, 500);
  }
  if (!plan) return json({ error: 'Unknown plan' }, 400);
  if (planId === 'free') {
    return json({ error: 'The free plan does not require checkout' }, 400);
  }

  const { data: existing, error: subscriptionError } = await userClient
    .from('workspace_subscriptions')
    .select('provider_customer_id, provider_subscription_id, status, plan_id')
    .eq('workspace_id', workspaceId)
    .maybeSingle();
  if (subscriptionError) {
    console.error('[billing-checkout] subscription lookup failed:', subscriptionError.code ?? 'unknown');
    return json({ error: 'Unable to start checkout' }, 500);
  }

  const existingSubscriptionId =
    typeof existing?.provider_subscription_id === 'string' ? existing.provider_subscription_id : null;
  const existingStatus = typeof existing?.status === 'string' ? existing.status : '';
  const existingCustomerId =
    typeof existing?.provider_customer_id === 'string' ? existing.provider_customer_id : null;
  const hasLiveSubscription =
    Boolean(existingSubscriptionId) &&
    ['active', 'trialing', 'past_due', 'unpaid', 'paused', 'incomplete'].includes(existingStatus);

  if (hasLiveSubscription) {
    return json({
      error: 'У workspace уже есть подписка. Измените или отмените её в разделе управления подпиской.',
      code: 'subscription_exists',
    }, 409);
  }

  const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY');
  const priceId = Deno.env.get(priceEnvName(planId));
  const appUrl = (Deno.env.get('APP_URL') || '').trim().replace(/\/+$/, '');

  if (!stripeSecretKey || !priceId || !appUrl) {
    return json({ error: PROVIDER_NOT_CONFIGURED }, 503);
  }

  const successUrl = `${appUrl}/workspace/billing?id=${workspaceId}&checkout=success`;
  const cancelUrl = `${appUrl}/workspace/billing?id=${workspaceId}&checkout=cancel`;

  const params = new URLSearchParams();
  params.set('mode', 'subscription');
  params.set('line_items[0][price]', priceId);
  params.set('line_items[0][quantity]', '1');
  params.set('success_url', successUrl);
  params.set('cancel_url', cancelUrl);
  if (existingCustomerId) {
    // Reuse the Stripe customer so upgrades/retries do not orphan an existing
    // subscription or create a second billing profile.
    params.set('customer', existingCustomerId);
  }
  params.set('client_reference_id', workspaceId);
  params.set('metadata[workspace_id]', workspaceId);
  params.set('metadata[plan_id]', planId);
  params.set('metadata[user_id]', user.id);
  params.set('subscription_data[metadata][workspace_id]', workspaceId);
  params.set('subscription_data[metadata][plan_id]', planId);

  let stripeResponse: Response;
  try {
    stripeResponse = await fetchWithTimeout(
      STRIPE_CHECKOUT_URL,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${stripeSecretKey}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: params.toString(),
      },
      15000,
    );
  } catch (error) {
    console.error('[billing-checkout] Stripe request failed:', (error as Error)?.name ?? 'unknown');
    return json({ error: 'Unable to start checkout' }, 502);
  }

  const session = await stripeResponse.json().catch(() => null);
  if (!stripeResponse.ok || typeof session?.id !== 'string' || typeof session?.url !== 'string') {
    console.error(
      '[billing-checkout] Stripe rejected checkout session:',
      stripeResponse.status,
      session?.error?.type ?? 'unknown',
    );
    return json({ error: 'Unable to start checkout' }, 502);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { error: insertError } = await admin.from('billing_checkout_sessions').insert({
    workspace_id: workspaceId,
    user_id: user.id,
    plan_id: planId,
    provider: 'stripe',
    provider_session_id: session.id,
    status: 'pending',
    url: session.url,
  });
  if (insertError) {
    console.error('[billing-checkout] checkout session insert failed:', insertError.code ?? 'unknown');
    return json({ error: 'Unable to start checkout' }, 500);
  }

  return json({ url: session.url });
});
