# Billing Setup (Stripe)

The app ships a provider-agnostic billing foundation with Stripe as the first
provider. Nothing charges users until the secrets below are configured and the
Stripe webhook is registered.

## 1. Apply the migrations

Apply all migrations in order, or at minimum:

- `202612090010_billing.sql` — plans, subscriptions, usage.
- `202612110009_billing_checkout.sql` — checkout sessions with admin-only RLS.
- `202612110016_security_hardening_followup2.sql` — `last_event_created`,
  `billing_webhook_events` and active/trialing-only plan limits.
- `202612120010_billing_effective_plan.sql` — billing display uses the same
  effective-plan rule as enforcement; provider IDs are admin-only.

The webhook inserts into `billing_webhook_events` and reads
`workspace_subscriptions.last_event_created`, so applying only the checkout
migration makes every webhook 500 after payment.

## 2. Deploy the functions

```bash
supabase functions deploy billing-checkout
supabase functions deploy billing-portal
supabase functions deploy billing-webhook --no-verify-jwt
```

`billing-checkout` keeps Supabase JWT verification (only signed-in users).
`billing-webhook` must have JWT verification disabled because Stripe
authenticates with its signature header, not a Supabase JWT. The durable
setting is now in `supabase/config.toml`:

```toml
[functions.billing-webhook]
verify_jwt = false
```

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
- `checkout.session.expired`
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

- A workspace with an existing live subscription is sent to the Billing Portal;
  checkout refuses to create a second subscription. This prevents orphaned
  Stripe customers/subscriptions.
- The webhook derives the plan from the configured `STRIPE_PRICE_*` price first,
  then falls back to metadata. Plan changes made directly in Stripe still need
  price IDs configured for the target plan.
- One subscription row per workspace; event IDs are deduped and
  `last_event_created` prevents stale events from overwriting newer state.
  `current_period_end` is set by subscription events, not checkout completion.
- Checkout return URLs use `APP_URL`, currently a web URL. Mobile deep-link
  returns require universal links/app-link configuration.
- No Stripe sandbox test has been run from this workspace.
- The non-admin billing screen shows «Только админ»; the server also enforces
  admin-only checkout. Provider customer/subscription IDs are admin-only.
