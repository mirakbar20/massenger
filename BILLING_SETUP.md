# Billing Setup (Stripe)

The app ships a provider-agnostic billing foundation with Stripe as the first
provider. Nothing charges users until the secrets below are configured and the
Stripe webhook is registered.

## 1. Apply the migration

`supabase/migrations/202612110009_billing_checkout.sql`

It creates `billing_checkout_sessions` with admin-only read RLS. The plan,
subscription and usage tables come from `202612090010_billing.sql`.

## 2. Deploy the functions

```bash
supabase functions deploy billing-checkout
supabase functions deploy billing-portal
supabase functions deploy billing-webhook --no-verify-jwt
```

`billing-checkout` keeps Supabase JWT verification (only signed-in users).
`billing-webhook` must have JWT verification disabled because Stripe
authenticates with its signature header, not a Supabase JWT.

## 3. Configure secrets

Use Stripe test mode first:

```bash
supabase secrets set \
  STRIPE_SECRET_KEY=sk_test_... \
  STRIPE_PRICE_PRO=price_... \
  STRIPE_PRICE_BUSINESS=price_... \
  STRIPE_WEBHOOK_SECRET=whsec_... \
  APP_URL=https://your-app.example
```

`APP_URL` is used for checkout success/cancel redirects and must be an absolute
URL reachable from the device/browser. `STRIPE_PRICE_<PLAN>` is derived from the
plan id: `pro` → `STRIPE_PRICE_PRO`, `business` → `STRIPE_PRICE_BUSINESS`.

## 4. Register the Stripe webhook

Endpoint:

```text
https://<project-ref>.supabase.co/functions/v1/billing-webhook
```

Events:

- `checkout.session.completed`
- `checkout.session.async_payment_succeeded`
- `checkout.session.async_payment_failed`
- `customer.subscription.created`
- `customer.subscription.updated`
- `customer.subscription.deleted`

The handler verifies `Stripe-Signature` (timestamp + v1 HMAC, 300s tolerance),
is idempotent, and upserts `workspace_subscriptions` via the service role.

## 5. Verify

1. Open **Workspace → Тариф и лимиты** as an owner/admin.
2. Choose Pro/Business → the app opens Stripe Checkout.
3. Complete a test payment; the webhook should switch the plan.
4. Open the billing screen again and confirm the plan/period.
5. Check `billing_checkout_sessions` and `workspace_subscriptions` in Supabase.

## Known limitations

- Downgrade to Free is done through the Stripe Billing Portal (illing-portal); plan changes land via webhooks.
- One subscription row per workspace; event IDs are deduped and `last_event_created` prevents stale/out-of-order events from overwriting newer state.
- `current_period_end` is set by subscription events, not checkout completion.
- No Stripe sandbox test has been run from this workspace.
- The non-admin billing screen shows “Только админ”; the server also enforces
  admin-only checkout.
