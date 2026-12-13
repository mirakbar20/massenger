import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

const STRIPE_PORTAL_URL = 'https://api.stripe.com/v1/billing_portal/sessions';
const PROVIDER_NOT_CONFIGURED = 'Billing provider is not configured';

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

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

  if (!isUuid(workspaceId)) {
    return json({ error: 'workspaceId must be a UUID' }, 400);
  }

  const { data: isAdmin, error: adminError } = await userClient.rpc('is_workspace_admin', {
    p_workspace_id: workspaceId,
    p_user_id: user.id,
  });
  if (adminError) {
    console.error('[billing-portal] admin check failed:', adminError.code ?? 'unknown');
    return json({ error: 'Unable to verify workspace access' }, 500);
  }
  if (!isAdmin) {
    return json({ error: 'Only workspace admins can manage billing' }, 403);
  }

  const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY');
  const appUrl = (Deno.env.get('APP_URL') || '').trim().replace(/\/+$/, '');

  if (!stripeSecretKey || !appUrl) {
    return json({ error: PROVIDER_NOT_CONFIGURED }, 503);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);
  const { data: subscription, error: subscriptionError } = await admin
    .from('workspace_subscriptions')
    .select('provider_customer_id')
    .eq('workspace_id', workspaceId)
    .maybeSingle();

  if (subscriptionError) {
    console.error('[billing-portal] subscription lookup failed:', subscriptionError.code ?? 'unknown');
    return json({ error: 'Unable to read billing details' }, 500);
  }

  const customerId =
    typeof subscription?.provider_customer_id === 'string'
      ? subscription.provider_customer_id.trim()
      : '';
  if (!customerId) {
    return json({ error: 'No billing customer for this workspace' }, 409);
  }

  const params = new URLSearchParams();
  params.set('customer', customerId);
  params.set('return_url', `${appUrl}/workspace/billing?id=${workspaceId}`);

  let stripeResponse: Response;
  try {
    stripeResponse = await fetchWithTimeout(
      STRIPE_PORTAL_URL,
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
    console.error('[billing-portal] Stripe request failed:', (error as Error)?.name ?? 'unknown');
    return json({ error: 'Unable to open billing portal' }, 502);
  }

  const session = await stripeResponse.json().catch(() => null);
  if (!stripeResponse.ok || typeof session?.url !== 'string') {
    console.error(
      '[billing-portal] Stripe rejected billing portal session:',
      stripeResponse.status,
      session?.error?.type ?? 'unknown',
    );
    return json({ error: 'Unable to open billing portal' }, 502);
  }

  return json({ url: session.url });
});
