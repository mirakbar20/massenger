import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compareMessages,
  describeSupabaseError,
  isSchemaCompatibilityError,
  looksEncrypted,
  parseMessageRecord,
} from '../.test-build/lib/messageUtils.js';

const message = (id, createdAt) => ({ id, createdAt, chatId: 'c', senderId: 's', text: id, type: 'text', status: 'sent' });

test('compareMessages orders by timestamp and breaks ties by id', () => {
  const a = message('a', '2026-01-01T00:00:00.000Z');
  const b = message('b', '2026-01-01T00:00:00.000Z');
  const c = message('c', '2026-01-01T00:00:01.000Z');
  assert.ok(compareMessages(a, b) < 0);
  assert.ok(compareMessages(b, a) > 0);
  assert.ok(compareMessages(a, c) < 0);
  assert.ok(compareMessages(c, a) > 0);
});

test('looksEncrypted recognizes the E2EE envelope only', () => {
  assert.equal(looksEncrypted(JSON.stringify({ ciphertext: 'a', iv: 'b', salt: 'c' })), true);
  assert.equal(looksEncrypted(JSON.stringify({ ciphertext: 'a', iv: 'b' })), false);
  assert.equal(looksEncrypted('plain text'), false);
  assert.equal(looksEncrypted(''), false);
});

test('parseMessageRecord keeps canonical fields', () => {
  const parsed = parseMessageRecord({
    content: 'hello',
    type: 'text',
    metadata: { replyTo: 'x' },
  });
  assert.deepEqual(parsed, { text: 'hello', type: 'text', metadata: { replyTo: 'x' } });
});

test('parseMessageRecord restores legacy media envelopes', () => {
  const parsed = parseMessageRecord({
    content: JSON.stringify({
      __chatpayMedia: true,
      url: 'https://cdn.example/file.jpg',
      type: 'image',
      metadata: { width: 100 },
    }),
    type: 'text',
  });
  assert.equal(parsed.type, 'image');
  assert.equal(parsed.text, 'https://cdn.example/file.jpg');
  assert.deepEqual(parsed.metadata, { width: 100 });
});

test('schema compatibility errors are classified without swallowing unrelated failures', () => {
  assert.equal(isSchemaCompatibilityError({ message: 'column "is_pinned" does not exist' }), true);
  assert.equal(isSchemaCompatibilityError({ message: 'PGRST204 could not find column' }), true);
  assert.equal(isSchemaCompatibilityError({ message: 'permission denied for table messages' }), false);
  assert.equal(isSchemaCompatibilityError(null), false);
});

test('describeSupabaseError maps known failures and truncates long messages', () => {
  assert.equal(describeSupabaseError(null, 'fallback'), 'fallback');
  assert.match(describeSupabaseError({ message: 'Bucket not found' }, 'fallback'), /bucket chat-media/);
  assert.match(
    describeSupabaseError({ message: 'new row violates row-level security policy' }, 'fallback'),
    /RLS/,
  );
  assert.match(
    describeSupabaseError({ message: 'Rate limit exceeded: too many messages per minute' }, 'fallback'),
    /Слишком много действий/,
  );
  const long = 'x'.repeat(300);
  const described = describeSupabaseError({ message: long }, 'fallback');
  assert.equal(described.length, 220);
  assert.ok(described.endsWith('...'));
});
