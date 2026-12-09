import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SECURE_STORE_CHUNK_SIZE,
  chunkCountKey,
  chunkKey,
  splitIntoChunks,
} from '../.test-build/lib/secureStoreChunks.js';

test('splitIntoChunks keeps empty values empty', () => {
  assert.deepEqual(splitIntoChunks(''), []);
});

test('splitIntoChunks splits by the configured size and preserves content', () => {
  const value = 'a'.repeat(SECURE_STORE_CHUNK_SIZE * 2 + 1);
  const chunks = splitIntoChunks(value);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, SECURE_STORE_CHUNK_SIZE);
  assert.equal(chunks[1].length, SECURE_STORE_CHUNK_SIZE);
  assert.equal(chunks[2].length, 1);
  assert.equal(chunks.join(''), value);
});

test('splitIntoChunks does not create an extra empty chunk on exact multiples', () => {
  const value = 'b'.repeat(SECURE_STORE_CHUNK_SIZE * 2);
  const chunks = splitIntoChunks(value);
  assert.equal(chunks.length, 2);
  assert.equal(chunks.join(''), value);
});

test('splitIntoChunks supports a custom chunk size', () => {
  assert.deepEqual(splitIntoChunks('abcdef', 2), ['ab', 'cd', 'ef']);
  assert.deepEqual(splitIntoChunks('abc', 5), ['abc']);
});

test('splitIntoChunks rejects invalid sizes', () => {
  assert.throws(() => splitIntoChunks('x', 0));
  assert.throws(() => splitIntoChunks('x', -1));
});

test('splitIntoChunks measures UTF-8 bytes for non-ASCII sessions', () => {
  const value = '😀'.repeat(1000);
  const chunks = splitIntoChunks(value);
  assert.equal(chunks.join(''), value);
  assert.ok(chunks.length > 1);
  for (const chunk of chunks) {
    assert.ok(Buffer.byteLength(chunk, 'utf8') <= SECURE_STORE_CHUNK_SIZE);
  }
});

test('chunk keys are stable and distinct from the base key', () => {
  assert.equal(chunkKey('sb-auth', 2), 'sb-auth__chunk_2');
  assert.equal(chunkCountKey('sb-auth'), 'sb-auth__chunk_count');
});
