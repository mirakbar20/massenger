import assert from 'node:assert/strict';
import test from 'node:test';

import { computeSafetyNumber } from '../.test-build/lib/safetyNumber.js';

const keyA = '{"kty":"EC","crv":"P-256","x":"aaa","y":"bbb"}';
const keyB = '{"kty":"EC","crv":"P-256","x":"ccc","y":"ddd"}';

test('safety number is deterministic regardless of key order', async () => {
  const one = await computeSafetyNumber([keyA, keyB]);
  const two = await computeSafetyNumber([keyB, keyA]);
  assert.equal(one, two);
  assert.match(one, /^(\d{5} ){5}\d{5}$/);
});

test('safety number changes when a key changes', async () => {
  const one = await computeSafetyNumber([keyA, keyB]);
  const two = await computeSafetyNumber([keyA, keyB + 'x']);
  assert.notEqual(one, two);
});

test('empty key set has no safety number', async () => {
  assert.equal(await computeSafetyNumber([]), '');
});
