// Shared helpers for inbound webhook authentication.
// Keep the raw request body for HMAC verification: re-serializing JSON would
// change whitespace and invalidate the signature.

export function getHeaderSecret(req: Request, headerNames: string[]): string | null {
  for (const name of headerNames) {
    const value = req.headers.get(name);
    if (value) return value.trim();
  }

  const authorization = req.headers.get('authorization');
  if (authorization?.toLowerCase().startsWith('bearer ')) {
    return authorization.slice(7).trim();
  }

  return null;
}

export function timingSafeEqual(left: string, right: string): boolean {
  const a = left.trim();
  const b = right.trim();
  if (a.length !== b.length) return false;

  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function hmacSha256Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    new TextEncoder().encode(payload)
  );

  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function stripSignaturePrefix(signature: string): string {
  return signature.replace(/^sha256=/i, '').trim().toLowerCase();
}
