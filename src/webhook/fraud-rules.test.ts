import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreFraudByRules } from './fraud-rules';
import type { PineEvent, Transaction } from '../shared/types';

const NOON_IST = '2026-01-15T06:30:00.000Z';

function history(n: number, amount = 150_000, method = 'UPI'): Transaction[] {
  return Array.from({ length: n }, (_, i) => ({
    id: `t${i}`, orderId: `o${i}`, merchantId: 'M', amount, currency: 'INR',
    paymentMethod: method, status: 'CAPTURED', createdAt: `2026-01-1${i % 5}T06:00:00.000Z`, customerId: `c${i}`,
  }));
}

function event(amount: number, opts: Partial<{ method: string; at: string; type: string; customer: string }> = {}): PineEvent {
  return {
    event_id: 'e', event_type: (opts.type ?? 'payment.captured') as PineEvent['event_type'],
    created_at: opts.at ?? NOON_IST, merchant_id: 'M',
    data: { order_id: 'new', payment_id: 'p', amount, currency: 'INR', payment_method: (opts.method ?? 'UPI') as 'UPI', status: 'CAPTURED', customer_id: opts.customer ?? 'cx' },
  };
}

test('ordinary payment is LOW risk', () => {
  const s = scoreFraudByRules(event(160_000), history(10));
  assert.equal(s.risk, 'LOW');
  assert.deepEqual(s.flags, []);
});

test('amount above 3x average is HIGH', () => {
  const s = scoreFraudByRules(event(500_000), history(10));
  assert.equal(s.risk, 'HIGH');
  assert.ok(s.flags.includes('amount_spike'));
});

test('failures then success from same customer is card testing', () => {
  const at = Date.parse(NOON_IST);
  const h: Transaction[] = [...history(5), ...[1, 2].map((k) => ({
    id: `f${k}`, orderId: `f${k}`, merchantId: 'M', amount: 99_900, currency: 'INR', paymentMethod: 'UPI',
    status: 'FAILED', createdAt: new Date(at - k * 20_000).toISOString(), customerId: 'cx',
  }))];
  const s = scoreFraudByRules(event(99_900, { customer: 'cx' }), h);
  assert.equal(s.risk, 'HIGH');
  assert.ok(s.flags.includes('card_testing_pattern'));
});

test('night-time IST with an unseen method is MEDIUM', () => {
  const s = scoreFraudByRules(event(150_000, { method: 'BNPL', at: '2026-01-15T21:10:00.000Z' }), history(10));
  assert.equal(s.risk, 'MEDIUM');
  assert.deepEqual(s.flags.sort(), ['odd_hour_ist', 'unusual_payment_method']);
});

test('large round amount with no history is HIGH', () => {
  const s = scoreFraudByRules(event(20_000_000), []);
  assert.equal(s.risk, 'HIGH');
  assert.ok(s.flags.includes('large_round_amount'));
});
