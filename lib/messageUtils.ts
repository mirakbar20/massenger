// Pure message helpers shared by the chat store and unit tests.
// Keep this module free of React Native / Supabase imports.

import type { Message } from '@/types';

/** Stable message order: timestamp, then id for equal timestamps. */
export function compareMessages(a: Message, b: Message): number {
  const aTime = new Date(a.createdAt).getTime();
  const bTime = new Date(b.createdAt).getTime();
  if (aTime !== bTime) return aTime - bTime;
  return a.id.localeCompare(b.id);
}

/** Detect an encrypted payload by content shape (works without is_encrypted). */
export function looksEncrypted(content: string): boolean {
  try {
    const parsed = JSON.parse(content);
    return !!(
      parsed &&
      typeof parsed === 'object' &&
      typeof parsed.ciphertext === 'string' &&
      typeof parsed.iv === 'string' &&
      typeof parsed.salt === 'string'
    );
  } catch {
    return false;
  }
}

export function isSchemaCompatibilityError(error: any): boolean {
  const message = String(error?.message || error?.details || error?.hint || error || '');
  return /schema cache|schema is invalid|incompatible|could not find|column .* does not exist|unknown column|PGRST204|PGRST205|42P01|42703|42P10|relationship .* not found|invalid input syntax/i.test(message);
}

export function parseMessageRecord(record: any): {
  text: string;
  type: Message['type'];
  metadata?: Record<string, unknown>;
} {
  const rawText = String(record?.content ?? record?.text ?? '');
  const storedType = (record?.type || 'text') as Message['type'];
  const storedMetadata = record?.metadata || undefined;

  // Legacy installations only have messages.text. Preserve attachment
  // semantics there as a small JSON envelope until the schema migration runs.
  if (storedType === 'text' && rawText.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawText);
      if (parsed?.__chatpayMedia === true && typeof parsed.url === 'string') {
        return {
          text: parsed.url,
          type: (parsed.type || 'file') as Message['type'],
          metadata: parsed.metadata || storedMetadata,
        };
      }
    } catch {
      // Plain text and encrypted JSON continue through the normal path.
    }
  }

  return {
    text: rawText,
    type: storedType,
    metadata: storedMetadata,
  };
}

export function describeSupabaseError(error: any, fallback: string): string {
  const message = String(error?.message || error?.details || error?.hint || '').trim();
  if (!message) return fallback;
  if (/bucket not found/i.test(message)) {
    return 'В Supabase не создан Storage bucket chat-media. Примените миграцию чата.';
  }
  if (/row-level security|unauthorized|accessdenied|forbidden/i.test(message)) {
    return 'Supabase отклонил операцию по RLS/правам. Проверьте авторизацию и политики проекта.';
  }
  if (/rate limit/i.test(message)) {
    return 'Слишком много действий. Подождите немного и попробуйте снова.';
  }
  if (isSchemaCompatibilityError(error)) {
    return 'Схема Supabase не обновлена: нужны колонки messages.sender_id/content/type/metadata. Примените миграцию чата.';
  }
  return message.length > 220 ? `${message.slice(0, 217)}...` : message;
}
