import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { verifySignature } from './verify';

const secret = 'test_secret';
const body = Buffer.from(JSON.stringify({ event_id: 'evt_1', data: { amount: 149900 } }));
const sign = (b: Buffer, s = secret) => crypto.createHmac('sha256', s).update(b).digest('hex');

test('accepts a correctly signed payload', () => {
  assert.equal(verifySignature(body, sign(body), secret), true);
});

test('rejects a payload modified after signing', () => {
  const tampered = Buffer.from(body.toString().replace('149900', '1499000'));
  assert.equal(verifySignature(tampered, sign(body), secret), false);
});

test('rejects a signature made with a different secret', () => {
  assert.equal(verifySignature(body, sign(body, 'other'), secret), false);
});

test('rejects malformed / wrong-length signatures without throwing', () => {
  assert.equal(verifySignature(body, 'abc', secret), false);
  assert.equal(verifySignature(body, '', secret), false);
});
