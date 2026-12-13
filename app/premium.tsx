import { Redirect } from 'expo-router';

// The old standalone Premium purchase screen was a mock: it showed a price
// that no Stripe plan used and only raised an alert. Paid plans are managed by
// workspace billing, so send every entry point there instead of faking a
// purchase.
export default function PremiumScreen() {
  return <Redirect href={'/workspace/billing' as any} />;
}
