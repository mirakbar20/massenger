import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { hmacSha256Hex, timingSafeEqual } from '../_shared/webhookAuth.ts';

const SIGNATURE_TOLERANCE_SECONDS = 300;
const PROVIDER_NOT_CONFIGURED = 'Webhook is not configured';

type AdminClient = ReturnType<typeof createClient>;
type StripeObject = Record<string, any>;

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });

const asObject = (value: unknown): StripeObject =>
  value && typeof value === 'object' ? (value as StripeObject) : {};

const asId = (value: unknown): string | null => {
  if (typeof value === 'string' && value) return value;
  const object = asObject(value);
  return typeof object.id === 'string' && object.id ? object.id : null;
};

const asUuid = (value: unknown): string | null =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;

const asPlanId = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const planId = value.trim().toLowerCase();
  return /^[a-z0-9_-]{1,40}$/.test(planId) ? planId : null;
};

const parseStripeSignature = (header: string) => {
  let timestamp = '';
  const signatures: string[] = [];

  for (const part of header.split(',')) {
    const separator = part.indexOf('=');
    if (separator === -1) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (!value) continue;
    if (key === 't') timestamp = value;
    else if (key === 'v1') signatures.push(value.toLowerCase());
  }

  return { timestamp, signatures };
};

const mapSubscriptionStatus = (
  value: unknown,
): 'active' | 'trialing' | 'past_due' | 'canceled' => {
  switch (value) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'canceled':
    case 'incomplete_expired':
      return 'canceled';
    case 'past_due':
    case 'unpaid':
    case 'incomplete':
    case 'paused':
    default:
      return 'past_due';
  }
};

const periodEndIso = (subscription: StripeObject): string | null => {
  const items = Array.isArray(subscription.items?.data) ? subscription.items.data : [];
  const raw = subscription.current_period_end ?? items[0]?.current_period_end;
  const seconds = typeof raw === 'number' ? raw : Number.NaN;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString();
};

const planExists = async (admin: AdminClient, planId: string): Promise<boolean> => {
  const { data, error } = await admin
    .from('plans')
    .select('id')
    .eq('id', planId)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
};

const findSubscriptionByProviderId = async (admin: AdminClient, providerSubscriptionId: string) => {
  const { data, error } = await admin
    .from('workspace_subscriptions')
    .select('workspace_id, plan_id')
    .eq('provider_subscription_id', providerSubscriptionId)
    .maybeSingle();
  if (error) throw error;
  return data;
};

const handleCheckoutCompleted = async (admin: AdminClient, rawSession: unknown) => {
  const session = asObject(rawSession);
  const metadata = asObject(session.metadata);
  const workspaceId =
    asUuid(session.client_reference_id) ?? asUuid(metadata.workspace_id);
  const planId = asPlanId(metadata.plan_id);

  if (!workspaceId || !planId || planId === 'free') return;
  if (!(await planExists(admin, planId))) return;

  const row: Record<string, unknown> = {
    workspace_id: workspaceId,
    plan_id: planId,
    status: session.payment_status === 'unpaid' ? 'past_due' : 'active',
    provider: 'stripe',
    updated_at: new Date().toISOString(),
  };

  const customerId = asId(session.customer);
  const subscriptionId = asId(session.subscription);
  if (customerId) row.provider_customer_id = customerId;
  if (subscriptionId) row.provider_subscription_id = subscriptionId;

  const { error } = await admin
    .from('workspace_subscriptions')
    .upsert(row, { onConflict: 'workspace_id' });
  if (error) throw error;

  if (typeof session.id === 'string' && session.id) {
    const { error: checkoutError } = await admin
      .from('billing_checkout_sessions')
      .update({ status: 'completed', completed_at: new Date().toISOString() })
      .eq('provider_session_id', session.id);
    if (checkoutError) {
      console.error('[billing-webhook] checkout row update failed:', checkoutError.code ?? 'unknown');
    }
  }
};

const handleSubscriptionEvent = async (
  admin: AdminClient,
  eventType: string,
  rawSubscription: unknown,
) => {
  const subscription = asObject(rawSubscription);
  const subscriptionId = typeof subscription.id === 'string' ? subscription.id : null;
  if (!subscriptionId) return;

  const metadata = asObject(subscription.metadata);
  let workspaceId = asUuid(metadata.workspace_id);
  let existingPlanId: string | null = null;

  if (!workspaceId || !asPlanId(metadata.plan_id)) {
    const existing = await findSubscriptionByProviderId(admin, subscriptionId);
    if (!workspaceId && existing) workspaceId = asUuid(existing.workspace_id);
    if (existing) existingPlanId = asPlanId(existing.plan_id);
  }

  if (!workspaceId) return;

  const status = mapSubscriptionStatus(subscription.status);
  const canceled = eventType === 'customer.subscription.deleted' || status === 'canceled';

  let planId: string | null = 'free';
  if (!canceled) {
    const candidate = asPlanId(metadata.plan_id) ?? existingPlanId;
    planId = candidate && (candidate === 'free' || (await planExists(admin, candidate)))
      ? candidate
      : null;
  }
  if (!planId) return;

  const row: Record<string, unknown> = {
    workspace_id: workspaceId,
    plan_id: planId,
    status,
    provider: 'stripe',
    provider_subscription_id: subscriptionId,
    updated_at: new Date().toISOString(),
  };

  const customerId = asId(subscription.customer);
  if (customerId) row.provider_customer_id = customerId;

  const periodEnd = periodEndIso(subscription);
  if (periodEnd) row.current_period_end = periodEnd;

  const { error } = await admin
    .from('workspace_subscriptions')
    .upsert(row, { onConflict: 'workspace_id' });
  if (error) throw error;
};

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const webhookSecret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
  if (!webhookSecret) return json({ error: PROVIDER_NOT_CONFIGURED }, 503);

  const signatureHeader = req.headers.get('stripe-signature');
  if (!signatureHeader) return json({ error: 'Invalid signature' }, 400);

  const rawBody = await req.text();
  const { timestamp, signatures } = parseStripeSignature(signatureHeader);
  const timestampSeconds = Number(timestamp);

  if (!timestamp || !Number.isFinite(timestampSeconds) || signatures.length === 0) {
    return json({ error: 'Invalid signature' }, 400);
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > SIGNATURE_TOLERANCE_SECONDS) {
    return json({ error: 'Invalid signature' }, 400);
  }

  const expectedSignature = await hmacSha256Hex(webhookSecret, `${timestamp}.${rawBody}`);
  const verified = signatures.some((signature) => timingSafeEqual(signature, expectedSignature));
  if (!verified) return json({ error: 'Invalid signature' }, 400);

  let event: StripeObject;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return json({ error: 'Invalid payload' }, 400);
  }

  if (!event || typeof event.type !== 'string' || !event.data?.object) {
    return json({ error: 'Invalid payload' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return json({ error: PROVIDER_NOT_CONFIGURED }, 503);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey);

  try {
    switch (event.type) {
      case 'checkout.session.completed':
      case 'checkout.session.async_payment_succeeded':
        await handleCheckoutCompleted(admin, event.data.object);
        break;
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted':
        await handleSubscriptionEvent(admin, event.type, event.data.object);
        break;
      default:
        break;
    }
    return json({ received: true });
  } catch (error) {
    const code = typeof (error as { code?: unknown })?.code === 'string'
      ? (error as { code: string }).code
      : 'unknown';
    console.error(
      '[billing-webhook] event processing failed:',
      event.id ?? 'unknown',
      event.type,
      code,
    );
    return json({ error: 'Unable to process event' }, 500);
  }
});
