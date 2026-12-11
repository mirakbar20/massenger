import assert from 'node:assert/strict';
import test from 'node:test';

import {
  isSafetyNumberMatch,
  normalizeSafetyNumber,
} from '../.test-build/lib/safetyNumberScan.js';

test('normalizeSafetyNumber strips spaces and hyphens', () => {
  assert.equal(normalizeSafetyNumber(' 12 345-67 '), '1234567');
  assert.equal(normalizeSafetyNumber(''), '');
});

test('safety number QR comparison is normalized', () => {
  assert.equal(isSafetyNumberMatch('12345 67890', '1234567890'), true);
  assert.equal(isSafetyNumberMatch('12345-67890', '1234567890'), true);
  assert.equal(isSafetyNumberMatch('12345 67891', '1234567890'), false);
  assert.equal(isSafetyNumberMatch('', '1234567890'), false);
});
