// ============================================================
// openExternal — the only sanctioned way to hand a URL to the OS
// ============================================================
// `messages.content` is arbitrary member-provided text, so no URL that comes
// from a message may be trusted. RLS scopes rows to chat members, but any
// member can still write `tel:`, `sms:`, `market://`, a custom app deep link
// or a look-alike `https://` phishing domain. Passing those straight to
// `Linking.openURL` would let a malicious member trigger calls, SMS or
// deep-link navigation with a single victim tap.

import { Linking } from 'react-native';
import { platformAlert } from '@/lib/platformAlert';

const SAFE_URL = /^https?:\/\//i;

export function isSafeHttpUrl(value: unknown): value is string {
  return typeof value === 'string' && SAFE_URL.test(value.trim());
}

interface OpenExternalOptions {
  /** Suppress the failure alert (legacy rows that were always no-ops before). */
  silent?: boolean;
}

/**
 * Guarded opener. Rejects everything that is not a well-formed http(s) URL
 * before it reaches the OS, and reports failures through the app's
 * platform-consistent alert instead of leaking Linking internals.
 */
export async function openExternal(
  url: unknown,
  options: OpenExternalOptions = {},
): Promise<void> {
  const notify = () => {
    if (options.silent) return;
    platformAlert('Не удалось открыть', 'Ссылка недоступна на этом устройстве.');
  };

  if (!isSafeHttpUrl(url)) {
    notify();
    return;
  }

  try {
    await Linking.openURL((url as string).trim());
  } catch {
    notify();
  }
}
