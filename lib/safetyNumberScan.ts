// Pure helpers for comparing a scanned safety-number QR with the displayed one.
// No React Native / Supabase imports so this can be unit-tested.

export function normalizeSafetyNumber(value: string): string {
  return String(value || '').replace(/[\s-]/g, '');
}

export function isSafetyNumberMatch(scanned: string, expected: string): boolean {
  const scannedNormalized = normalizeSafetyNumber(scanned);
  if (!scannedNormalized) return false;
  return scannedNormalized === normalizeSafetyNumber(expected);
}
