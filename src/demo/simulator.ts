// demo/simulator.ts
// Builds realistic Pine Labs webhook events, signs them with HMAC-SHA256 exactly
// as Pine Labs would, and POSTs them to this server's real /webhook/pinelabs
// endpoint. This exercises the production code path end-to-end: raw-body
// capture → signature verification → persistence → fraud scoring → alerting.

import crypto from 'crypto';
import { config, DEMO_MERCHANT_ID } from '../config';
import { makeOrderId } from '../payments/store';
import type { PineEvent, PinePaymentData } from '../shared/types';

export const SCENARIOS = {
  normal: 'Normal UPI payment (₹1,499) — expected LOW risk',
  amount_spike: 'Card payment far above the merchant average (₹48,500)',
  card_testing: 'Two declines then a success from the same card within a minute',
  odd_hour: 'Payment at 02:40 IST with an unseen method (BNPL)',
  large_round: 'Round ₹2,00,000 net-banking transfer with no comparable history',
} as const;

export type Scenario = keyof typeof SCENARIOS;

export function isScenario(s: unknown): s is Scenario {
  return typeof s === 'string' && s in SCENARIOS;
}

function suffix(): string {
  return crypto.randomBytes(4).toString('hex').toUpperCase().replace(/[^A-Z0-9]/g, 'X').slice(0, 6);
}

function paymentEvent(
  type: 'payment.captured' | 'payment.failed',
  amountRupees: number,
  method: PinePaymentData['payment_method'],
  customerId: string,
  at: Date,
  failure?: string
): PineEvent {
  const orderId = makeOrderId(at, suffix());
  return {
    event_id: `evt_${crypto.randomBytes(8).toString('hex')}`,
    event_type: type,
    created_at: at.toISOString(),
    merchant_id: DEMO_MERCHANT_ID,
    data: {
      order_id: orderId,
      payment_id: `pay_${crypto.randomBytes(6).toString('hex')}`,
      amount: amountRupees * 100,
      currency: 'INR',
      payment_method: method,
      status: type === 'payment.captured' ? 'CAPTURED' : 'FAILED',
      customer_id: customerId,
      ...(failure ? { failure_reason: failure } : {}),
    },
  };
}

export function buildScenario(s: Scenario): PineEvent[] {
  const now = new Date();
  const cust = `cust_${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  switch (s) {
    case 'normal':
      return [paymentEvent('payment.captured', 1499, 'UPI', cust, now)];
    case 'amount_spike':
      return [paymentEvent('payment.captured', 48500, 'CARD', cust, now)];
    case 'card_testing':
      return [
        paymentEvent('payment.failed', 999, 'CARD', cust, new Date(now.getTime() - 50_000), 'CVV_MISMATCH'),
        paymentEvent('payment.failed', 999, 'CARD', cust, new Date(now.getTime() - 25_000), 'INSUFFICIENT_FUNDS'),
        paymentEvent('payment.captured', 999, 'CARD', cust, now),
      ];
    case 'odd_hour': {
      // Most recent 02:40 IST (= 21:10 UTC the previous day)
      const at = new Date(now);
      at.setUTCHours(21, 10, 0, 0);
      if (at > now) at.setUTCDate(at.getUTCDate() - 1);
      return [paymentEvent('payment.captured', 2199, 'BNPL', cust, at)];
    }
    case 'large_round':
      return [paymentEvent('payment.captured', 200000, 'NETBANKING', cust, now)];
  }
}

export function sign(body: string, secret = config.webhookSecret): string {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

export interface DeliveryResult {
  eventId: string;
  eventType: string;
  orderId: string;
  amount: number;
  signature: string;
  tampered: boolean;
  httpStatus: number;
  response: unknown;
}

/** Sign and POST events to our own webhook endpoint, sequentially. */
export async function deliverEvents(events: PineEvent[], tamper: boolean): Promise<DeliveryResult[]> {
  const results: DeliveryResult[] = [];
  for (const event of events) {
    const body = JSON.stringify(event);
    const signature = sign(body);
    // Tampering = modifying the payload after it was signed (e.g. a MITM raising the amount).
    const sent = tamper ? body.replace(`"amount":${(event.data as PinePaymentData).amount}`, `"amount":${(event.data as PinePaymentData).amount * 10}`) : body;
    const res = await fetch(`http://127.0.0.1:${config.port}/webhook/pinelabs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Pine-Signature': signature },
      body: sent,
    });
    results.push({
      eventId: event.event_id,
      eventType: event.event_type,
      orderId: (event.data as PinePaymentData).order_id,
      amount: (event.data as PinePaymentData).amount,
      signature,
      tampered: tamper,
      httpStatus: res.status,
      response: await res.json().catch(() => null),
    });
  }
  return results;
}
