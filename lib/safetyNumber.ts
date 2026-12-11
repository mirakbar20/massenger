// Deterministic safety number for a set of public keys.
// Pure helper (no React Native / Supabase imports) so it can be unit-tested.

export async function computeSafetyNumber(publicKeys: string[]): Promise<string> {
  const normalized = publicKeys
    .map((key) => String(key || '').trim())
    .filter(Boolean)
    .sort();
  if (normalized.length === 0) return '';

  const data = normalized.join('|');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(data));
  const bytes = Array.from(new Uint8Array(digest)).slice(0, 10);
  const digits = bytes.map((byte) => byte.toString().padStart(3, '0')).join('').slice(0, 30);
  return digits.match(/.{1,5}/g)?.join(' ') || digits;
}
