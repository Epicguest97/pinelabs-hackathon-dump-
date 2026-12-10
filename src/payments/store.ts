// payments/store.ts
// Seeded, in-memory stand-in for the Pine Labs Plural API (orders, refunds,
// settlements). Used whenever live Pine Labs credentials are not configured.
//
// All amounts are in paise, matching the Plural API. Data is generated from a
// fixed PRNG seed relative to "today", so every boot produces the same story:
// ~2 weeks of orders, T+1 settlements, and one deliberately short settlement
// that the discrepancy analysis can explain.

import crypto from 'crypto';
import { DEMO_MERCHANT_ID } from '../config';

export type OrderStatus = 'CAPTURED' | 'FAILED' | 'PENDING' | 'CANCELLED' | 'REFUNDED' | 'PARTIALLY_REFUNDED';
export type PaymentMethod = 'UPI' | 'CARD' | 'NETBANKING' | 'WALLET' | 'BNPL';

export interface Order {
  orderId: string;
  merchantId: string;
  merchantOrderReference: string;
  amount: number; // paise
  refundedAmount: number; // paise
  currency: 'INR';
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  customerId: string;
  createdAt: string;
  /** Set when an order was captured but held back from its settlement batch. */
  settlementHold?: string;
}

export interface Refund {
  refundId: string;
  orderId: string;
  amount: number;
  status: 'PROCESSED';
  reason: string;
  createdBy: string;
  createdAt: string;
}

export interface Settlement {
  settlementId: string;
  utr: string;
  merchantId: string;
  settlementDate: string; // YYYY-MM-DD (date funds hit the bank)
  businessDate: string; // YYYY-MM-DD (date of the orders it covers)
  grossAmount: number;
  feeAmount: number;
  refundDeductions: number;
  amount: number; // net credited
  currency: 'INR';
  ordersIncluded: number;
  orderIds: string[];
  status: 'PROCESSED' | 'PENDING';
}

export const MDR_RATE = 0.018; // 1.8% merchant discount rate (demo assumption)

const state = {
  orders: new Map<string, Order>(),
  refunds: new Map<string, Refund>(),
  settlements: new Map<string, Settlement>(), // by UTR
};

// ─── Deterministic PRNG (mulberry32) ──────────────────────────────────────────

function prng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ALPHANUM = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function code(rand: () => number, len: number): string {
  let s = '';
  for (let i = 0; i < len; i++) s += ALPHANUM[Math.floor(rand() * ALPHANUM.length)];
  return s;
}

/** Pine Labs-style order ID: v1-YYMMDDHHMM-aa-XXXXXX */
export function makeOrderId(date: Date, suffix: string): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${String(date.getUTCFullYear()).slice(2)}${p(date.getUTCMonth() + 1)}${p(date.getUTCDate())}${p(date.getUTCHours())}${p(date.getUTCMinutes())}`;
  return `v1-${stamp}-aa-${suffix}`;
}

export function ymd(d: Date): string {
  return d.toISOString().slice(0, 10);
}

// ─── Seeding ──────────────────────────────────────────────────────────────────

export function seedPayments(): void {
  state.orders.clear();
  state.refunds.clear();
  state.settlements.clear();

  const rand = prng(20241207);
  const methods: PaymentMethod[] = ['UPI', 'UPI', 'UPI', 'CARD', 'CARD', 'NETBANKING', 'WALLET'];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const DAYS = 14;

  for (let d = DAYS; d >= 0; d--) {
    const day = new Date(today.getTime() - d * 86_400_000);
    const count = d === 0 ? 3 : 3 + Math.floor(rand() * 4);
    for (let i = 0; i < count; i++) {
      // Business hours 09:00–21:00 IST ≈ 03:30–15:30 UTC
      const minutes = 210 + Math.floor(rand() * 720);
      let created = new Date(day.getTime() + minutes * 60_000);
      if (created.getTime() > Date.now()) created = new Date(Date.now() - (i + 1) * 17 * 60_000); // no future timestamps
      const roll = rand();
      const status: OrderStatus = roll < 0.82 ? 'CAPTURED' : roll < 0.94 ? 'FAILED' : 'PENDING';
      const amount = (199 + Math.floor(rand() * 48) * 100) * 100; // ₹199 – ₹4,899
      const suffix = code(rand, 6);
      const order: Order = {
        orderId: makeOrderId(created, suffix),
        merchantId: DEMO_MERCHANT_ID,
        merchantOrderReference: `INV-${ymd(created).replace(/-/g, '')}-${String(i + 1).padStart(3, '0')}`,
        amount,
        refundedAmount: 0,
        currency: 'INR',
        status: d >= 2 && status === 'PENDING' ? 'CAPTURED' : status,
        paymentMethod: methods[Math.floor(rand() * methods.length)],
        customerId: `cust_${code(rand, 4)}`,
        createdAt: created.toISOString(),
      };
      state.orders.set(order.orderId, order);
    }
  }

  // A couple of historical refunds so settlements show deductions.
  const captured = Array.from(state.orders.values()).filter((o) => o.status === 'CAPTURED');
  for (const o of [captured[4], captured[17]].filter(Boolean)) {
    const amt = Math.round(o.amount / 2);
    o.refundedAmount = amt;
    o.status = 'PARTIALLY_REFUNDED';
    const r: Refund = {
      refundId: `rf_${code(rand, 10)}`,
      orderId: o.orderId,
      amount: amt,
      status: 'PROCESSED',
      reason: 'Customer returned one item',
      createdBy: 'system@seed',
      createdAt: new Date(new Date(o.createdAt).getTime() + 3 * 3_600_000).toISOString(),
    };
    state.refunds.set(r.refundId, r);
  }

  // Hold one high-value capture 5 days ago → that day's settlement comes up short.
  const heldDay = ymd(new Date(today.getTime() - 5 * 86_400_000));
  const heldCandidates = captured.filter((o) => o.createdAt.startsWith(heldDay));
  if (heldCandidates.length) {
    const held = heldCandidates.reduce((a, b) => (b.amount > a.amount ? b : a));
    held.settlementHold = 'Held for risk review (first-time BNPL customer, amount above daily average)';
    held.paymentMethod = 'BNPL';
  }

  // T+1 settlements for every completed business day.
  const banks = ['HDFC', 'ICIC', 'SBIN', 'UTIB'];
  for (let d = DAYS; d >= 1; d--) {
    const business = new Date(today.getTime() - d * 86_400_000);
    rebuildSettlement(ymd(business), `${banks[d % banks.length]}${code(rand, 4)}${String(1e7 + Math.floor(rand() * 9e7))}`);
  }
}

/** (Re)compute the settlement for one business date from current order/refund state. */
function rebuildSettlement(businessDate: string, utr: string): Settlement {
  const included = Array.from(state.orders.values()).filter(
    (o) =>
      o.createdAt.startsWith(businessDate) &&
      (o.status === 'CAPTURED' || o.status === 'PARTIALLY_REFUNDED' || o.status === 'REFUNDED') &&
      !o.settlementHold
  );
  const gross = included.reduce((s, o) => s + o.amount, 0);
  const fee = Math.round(gross * MDR_RATE);
  const refundDeductions = Array.from(state.refunds.values())
    .filter((r) => r.createdAt.startsWith(businessDate) && r.createdBy === 'system@seed')
    .reduce((s, r) => s + r.amount, 0);
  const settleDate = new Date(new Date(`${businessDate}T00:00:00Z`).getTime() + 86_400_000);

  const settlement: Settlement = {
    settlementId: `stl_${businessDate.replace(/-/g, '')}`,
    utr,
    merchantId: DEMO_MERCHANT_ID,
    settlementDate: ymd(settleDate),
    businessDate,
    grossAmount: gross,
    feeAmount: fee,
    refundDeductions,
    amount: gross - fee - refundDeductions,
    currency: 'INR',
    ordersIncluded: included.length,
    orderIds: included.map((o) => o.orderId),
    status: 'PROCESSED',
  };
  state.settlements.set(utr, settlement);
  return settlement;
}

seedPayments();

// ─── Accessors used by the service layer ─────────────────────────────────────

export const paymentStore = {
  orders: () => Array.from(state.orders.values()),
  order: (id: string) => state.orders.get(id),
  upsertOrder: (o: Order) => void state.orders.set(o.orderId, o),
  refunds: () => Array.from(state.refunds.values()),
  addRefund: (r: Refund) => void state.refunds.set(r.refundId, r),
  settlements: () => Array.from(state.settlements.values()),
  settlementByUtr: (utr: string) => state.settlements.get(utr.trim().toUpperCase()),
  newId: (prefix: string) => `${prefix}_${crypto.randomBytes(5).toString('hex')}`,
};
