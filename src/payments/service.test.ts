import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRefund, analyseSettlement, getSettlements, listOrders, ServiceError } from './service';
import { seedPayments } from './store';

test('refund cannot exceed the refundable balance', () => {
  seedPayments();
  const order = listOrders({ status: 'CAPTURED' })[0];
  createRefund({ orderId: order.orderId, amount: order.amount - 100, actor: 't' });
  assert.throws(() => createRefund({ orderId: order.orderId, amount: 200, actor: 't' }), (e: unknown) => e instanceof ServiceError && e.status === 409);
  const { order: after } = createRefund({ orderId: order.orderId, amount: 100, actor: 't' });
  assert.equal(after.status, 'REFUNDED');
});

test('exactly one seeded settlement has a discrepancy, explained by the held order', () => {
  seedPayments();
  const analyses = getSettlements().map((s) => analyseSettlement(s.utr));
  const short = analyses.filter((a) => a.hasDiscrepancy);
  assert.equal(short.length, 1);
  assert.equal(short[0].excludedOrders.length, 1);
  assert.ok(short[0].shortfallPaise > 0);
  for (const a of analyses.filter((x) => !x.hasDiscrepancy)) assert.equal(a.shortfallPaise, 0);
});
