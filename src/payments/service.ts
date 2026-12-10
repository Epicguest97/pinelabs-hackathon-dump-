// payments/service.ts
// Business logic behind both the REST API (used by the dashboard UI) and the
// agent's tool functions. Each exported function corresponds 1:1 to an agent
// tool, so the same workflows the LLM could trigger by name are exercised here
// directly by the UI.
//
//   payment queries      → listOrders, getOrder, summariseTransactions
//   refunds              → createRefund, cancelOrder
//   settlement analysis  → getSettlements, getSettlementByUTR, analyseSettlement

import { paymentStore, MDR_RATE, type Order, type Refund, type Settlement } from './store';
import { enqueueNotification } from '../notifications/queue';

export class ServiceError extends Error {
  constructor(public status: number, message: string, public code = 'BAD_REQUEST') {
    super(message);
  }
}

export const ORDER_ID_PATTERN = /^v1-\d{10}-aa-[A-Z0-9]{6}$/;

export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ─── Payment queries ──────────────────────────────────────────────────────────

export interface OrderFilter {
  status?: string;
  method?: string;
  q?: string;
  limit?: number;
}

export function listOrders(filter: OrderFilter = {}): Order[] {
  const q = filter.q?.trim().toLowerCase();
  return paymentStore
    .orders()
    .filter((o) => !filter.status || o.status === filter.status)
    .filter((o) => !filter.method || o.paymentMethod === filter.method)
    .filter(
      (o) =>
        !q ||
        o.orderId.toLowerCase().includes(q) ||
        o.merchantOrderReference.toLowerCase().includes(q) ||
        o.customerId.toLowerCase().includes(q)
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, filter.limit ?? 200);
}

export function getOrder(orderId: string): Order & { refunds: Refund[] } {
  if (!ORDER_ID_PATTERN.test(orderId)) {
    throw new ServiceError(400, 'Order IDs look like v1-XXXXXXXXXX-aa-XXXXXX — please double-check.', 'INVALID_ORDER_ID');
  }
  const order = paymentStore.order(orderId);
  if (!order) throw new ServiceError(404, `Order ${orderId} not found`, 'NOT_FOUND');
  return { ...order, refunds: paymentStore.refunds().filter((r) => r.orderId === orderId) };
}

export function summariseTransactions(days: number) {
  if (!Number.isFinite(days) || days < 1 || days > 90) throw new ServiceError(400, 'days must be between 1 and 90');
  const since = Date.now() - days * 86_400_000;
  const orders = paymentStore.orders().filter((o) => new Date(o.createdAt).getTime() >= since);
  const succeeded = orders.filter((o) => ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(o.status));
  const failed = orders.filter((o) => o.status === 'FAILED');
  const revenue = succeeded.reduce((s, o) => s + o.amount, 0);
  const refunded = orders.reduce((s, o) => s + o.refundedAmount, 0);

  const byMethod: Record<string, { count: number; amount: number }> = {};
  const byDay: Record<string, { captured: number; failed: number; amount: number }> = {};
  for (const o of orders) {
    const ok = succeeded.includes(o);
    byMethod[o.paymentMethod] ??= { count: 0, amount: 0 };
    byMethod[o.paymentMethod].count++;
    if (ok) byMethod[o.paymentMethod].amount += o.amount;
    const day = o.createdAt.slice(0, 10);
    byDay[day] ??= { captured: 0, failed: 0, amount: 0 };
    if (ok) {
      byDay[day].captured++;
      byDay[day].amount += o.amount;
    } else if (o.status === 'FAILED') byDay[day].failed++;
  }

  return {
    periodDays: days,
    totalOrders: orders.length,
    successfulPayments: succeeded.length,
    failedPayments: failed.length,
    successRatePct: orders.length ? +((succeeded.length / orders.length) * 100).toFixed(1) : 0,
    revenuePaise: revenue,
    refundedPaise: refunded,
    averageTicketPaise: succeeded.length ? Math.round(revenue / succeeded.length) : 0,
    byMethod,
    byDay: Object.entries(byDay)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, v]) => ({ date, ...v })),
  };
}

// ─── Refunds ──────────────────────────────────────────────────────────────────

export function createRefund(input: { orderId: string; amount?: number; reason?: string; actor: string }) {
  const order = paymentStore.order(input.orderId);
  if (!order) throw new ServiceError(404, `Order ${input.orderId} not found`, 'NOT_FOUND');
  if (!['CAPTURED', 'PARTIALLY_REFUNDED'].includes(order.status)) {
    throw new ServiceError(409, `Order is ${order.status}; only captured payments can be refunded`, 'NOT_REFUNDABLE');
  }
  const refundable = order.amount - order.refundedAmount;
  const amount = input.amount ?? refundable;
  if (!Number.isInteger(amount) || amount <= 0) throw new ServiceError(400, 'Refund amount must be a positive integer (paise)');
  if (amount > refundable) {
    throw new ServiceError(409, `Refund ${rupees(amount)} exceeds refundable balance ${rupees(refundable)}`, 'AMOUNT_EXCEEDS_BALANCE');
  }

  const refund: Refund = {
    refundId: paymentStore.newId('rf'),
    orderId: order.orderId,
    amount,
    status: 'PROCESSED',
    reason: input.reason?.slice(0, 200) || 'Merchant initiated',
    createdBy: input.actor,
    createdAt: new Date().toISOString(),
  };
  paymentStore.addRefund(refund);
  order.refundedAmount += amount;
  order.status = order.refundedAmount >= order.amount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

  enqueueNotification('refund.processed', {
    title: `Refund of ${rupees(amount)} processed`,
    body: `Order ${order.orderId} · ${refund.reason} · by ${input.actor}`,
    severity: 'info',
    data: { refundId: refund.refundId, orderId: order.orderId, amount },
  });

  return { refund, order };
}

export function cancelOrder(orderId: string, actor: string): Order {
  const order = paymentStore.order(orderId);
  if (!order) throw new ServiceError(404, `Order ${orderId} not found`, 'NOT_FOUND');
  if (order.status !== 'PENDING') throw new ServiceError(409, `Only PENDING orders can be cancelled (order is ${order.status})`, 'NOT_CANCELLABLE');
  order.status = 'CANCELLED';
  enqueueNotification('order.cancelled', {
    title: `Order cancelled`,
    body: `${order.orderId} (${rupees(order.amount)}) cancelled by ${actor}`,
    severity: 'info',
    data: { orderId },
  });
  return order;
}

// ─── Settlements ──────────────────────────────────────────────────────────────

export function getSettlements(from?: string, to?: string): Settlement[] {
  return paymentStore
    .settlements()
    .filter((s) => (!from || s.settlementDate >= from) && (!to || s.settlementDate <= to))
    .sort((a, b) => b.settlementDate.localeCompare(a.settlementDate));
}

export function getSettlementByUTR(utr: string): Settlement {
  const s = paymentStore.settlementByUtr(utr);
  if (!s) throw new ServiceError(404, `No settlement found for UTR ${utr}`, 'NOT_FOUND');
  return s;
}

/**
 * Settlement discrepancy analysis — the workflow from the agent system prompt:
 *   1. fetch the settlement  2. fetch all orders for that business date
 *   3. compare totals        4. explain what is included/excluded
 */
export function analyseSettlement(utr: string) {
  const s = getSettlementByUTR(utr);
  const dayOrders = paymentStore.orders().filter((o) => o.createdAt.startsWith(s.businessDate));
  const successful = dayOrders.filter((o) => ['CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED'].includes(o.status));
  const included = new Set(s.orderIds);
  const excluded = successful.filter((o) => !included.has(o.orderId));

  const expectedGross = successful.reduce((sum, o) => sum + o.amount, 0);
  const expectedFee = Math.round(expectedGross * MDR_RATE);
  const expectedNet = expectedGross - expectedFee - s.refundDeductions;
  const shortfall = expectedNet - s.amount;

  const findings: string[] = [
    `${successful.length} successful payments on ${s.businessDate} totalling ${rupees(expectedGross)} gross.`,
    `Settlement ${s.utr} credited ${rupees(s.amount)} net after ${rupees(s.feeAmount)} MDR (${(MDR_RATE * 100).toFixed(1)}%)` +
      (s.refundDeductions ? ` and ${rupees(s.refundDeductions)} refund deductions.` : '.'),
  ];
  if (excluded.length) {
    for (const o of excluded) {
      findings.push(`${o.orderId} (${rupees(o.amount)}, ${o.paymentMethod}) was not included — ${o.settlementHold ?? 'reason unknown; raise with Pine Labs support'}.`);
    }
    findings.push(`Excluded orders account for ${rupees(shortfall)} of the expected payout and should settle in a later cycle once released.`);
  } else {
    findings.push('All successful payments for the day are included — no discrepancy.');
  }

  return {
    settlement: s,
    expected: { grossPaise: expectedGross, feePaise: expectedFee, netPaise: expectedNet },
    shortfallPaise: shortfall,
    hasDiscrepancy: excluded.length > 0,
    excludedOrders: excluded,
    findings,
  };
}
