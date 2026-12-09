// SecureStore on Android/iOS has a per-value size limit (commonly ~2 KB).
// Supabase sessions are larger, especially after adding user metadata, so the
// session JSON is split into deterministic chunks. Splitting is measured in
// UTF-8 bytes, not UTF-16 characters, because Cyrillic/emoji metadata would
// otherwise exceed the native limit. The pure helpers are kept separate for
// unit tests.

export const SECURE_STORE_CHUNK_SIZE = 1800;

function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

export function splitIntoChunks(value: string, chunkSize: number = SECURE_STORE_CHUNK_SIZE): string[] {
  if (chunkSize <= 0) throw new Error('chunkSize must be positive');
  if (!value) return [];

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const char of value) {
    const charBytes = utf8ByteLength(char);
    if (current && currentBytes + charBytes > chunkSize) {
      chunks.push(current);
      current = '';
      currentBytes = 0;
    }
    current += char;
    currentBytes += charBytes;
  }

  if (current) chunks.push(current);
  return chunks;
}

export function chunkKey(baseKey: string, index: number): string {
  return `${baseKey}__chunk_${index}`;
}

export function chunkCountKey(baseKey: string): string {
  return `${baseKey}__chunk_count`;
}
