import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasPermission } from './rbac';
import { hashPassword, verifyPassword } from './users';

test('viewer is read-only', () => {
  assert.equal(hasPermission('viewer', 'payments:read'), true);
  assert.equal(hasPermission('viewer', 'refunds:create'), false);
  assert.equal(hasPermission('viewer', 'settlements:analyze'), false);
});

test('analyst can analyse and acknowledge but not move money', () => {
  assert.equal(hasPermission('analyst', 'settlements:analyze'), true);
  assert.equal(hasPermission('analyst', 'alerts:ack'), true);
  assert.equal(hasPermission('analyst', 'refunds:create'), false);
});

test('admin can issue refunds', () => {
  assert.equal(hasPermission('admin', 'refunds:create'), true);
});

test('scrypt password hashing round-trips and rejects wrong passwords', () => {
  const h = hashPassword('s3cret');
  assert.equal(verifyPassword('s3cret', h), true);
  assert.equal(verifyPassword('wrong', h), false);
  assert.equal(verifyPassword('s3cret', 'garbage'), false);
});
