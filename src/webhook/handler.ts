// webhook/handler.ts
// Express route handler for Pine Labs webhook events.
//
// Register this as: app.post('/webhook/pinelabs', express.raw({ type: '*/*' }), webhookHandler)
//
// CRITICAL: The route must use express.raw() NOT express.json().
// We need the raw buffer to verify the HMAC signature BEFORE parsing JSON.
// If you parse JSON first, the body is already consumed and signature check fails.

import type { Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';

import { verifySignature } from './verify';
import { scoreFraud } from './fraud';
import { saveTransaction, saveAlert } from '../db/store';
import { config } from '../config';
import { enqueueNotification, notificationBus } from '../notifications/queue';
import { paymentStore, type PaymentMethod } from '../payments/store';
import { rupees } from '../payments/service';
import type { PineEvent, FraudAlert, Transaction } from '../shared/types';

export async function webhookHandler(req: Request, res: Response): Promise<void> {
  // 1. Get the raw body buffer and signature header
  const rawBody = req.body as Buffer;
  const signature = req.headers['x-pine-signature'] as string | undefined;

  // 2. Always return 200 quickly — Pine Labs retries if we don't respond fast
  //    We do the heavy processing after responding
  if (!signature) {
    console.warn('[webhook] Missing X-Pine-Signature header — rejecting');
    res.status(400).json({ error: 'Missing signature' });
    return;
  }

  const secret = config.webhookSecret;
  const isValid = verifySignature(rawBody, signature, secret);

  if (!isValid) {
    console.warn('[webhook] Invalid signature — possible spoofed request');
    res.status(401).json({ error: 'Invalid signature' });
    return;
  }

  // 3. Signature is valid — respond 200 immediately, process async
  res.status(200).json({ received: true });

  // 4. Parse the event
  let event: PineEvent;
  try {
    event = JSON.parse(rawBody.toString('utf8')) as PineEvent;
  } catch (err) {
    console.error('[webhook] Failed to parse event JSON:', err);
    return;
  }

  console.log(`[webhook] Received event: ${event.event_type} id=${event.event_id}`);

  // 5. Persist the transaction to local DB for fraud history context
  if (event.event_type === 'payment.captured' || event.event_type === 'payment.failed') {
    const data = event.data as { order_id: string; amount: number; currency: string; payment_method?: string; customer_id?: string };
    const txn: Transaction = {
      id: uuidv4(),
      orderId: data.order_id,
      merchantId: event.merchant_id,
      amount: data.amount,
      currency: data.currency ?? 'INR',
      paymentMethod: data.payment_method ?? 'UNKNOWN',
      status: event.event_type === 'payment.captured' ? 'CAPTURED' : 'FAILED',
      createdAt: event.created_at,
      customerId: data.customer_id,
    };
    await saveTransaction(txn);

    // Mirror the payment into the orders view and notify connected dashboards.
    paymentStore.upsertOrder({
      orderId: data.order_id,
      merchantId: event.merchant_id,
      merchantOrderReference: `WH-${event.event_id.slice(-8)}`,
      amount: data.amount,
      refundedAmount: 0,
      currency: 'INR',
      status: txn.status as 'CAPTURED' | 'FAILED',
      paymentMethod: (data.payment_method ?? 'UPI') as PaymentMethod,
      customerId: data.customer_id ?? 'unknown',
      createdAt: event.created_at,
    });
    enqueueNotification(event.event_type, {
      title: `Payment ${txn.status === 'CAPTURED' ? 'captured' : 'failed'}: ${rupees(data.amount)}`,
      body: `${data.order_id} · ${txn.paymentMethod} · ${data.customer_id ?? 'guest'}`,
      severity: 'info',
      data: { orderId: data.order_id, eventId: event.event_id },
    });
  }

  // 6. Run fraud scoring on payment events
  if (
    event.event_type === 'payment.captured' ||
    event.event_type === 'payment.failed'
  ) {
    try {
      const score = await scoreFraud(event);
      console.log(`[webhook] Fraud score (${score.scoredBy}) for ${event.event_id}: ${score.risk} — ${score.reason}`);

      // 7. If HIGH or MEDIUM risk, save an alert
      if (score.risk === 'HIGH' || score.risk === 'MEDIUM') {
        const data = event.data as { amount: number; currency: string; order_id: string };
        const alert: FraudAlert = {
          id: uuidv4(),
          eventId: event.event_id,
          merchantId: event.merchant_id,
          risk: score.risk,
          reason: score.reason,
          flags: score.flags,
          amount: data.amount,
          currency: data.currency ?? 'INR',
          createdAt: new Date().toISOString(),
          acknowledged: false,
          orderId: data.order_id,
          eventType: event.event_type,
          scoredBy: score.scoredBy,
        };
        await saveAlert(alert);
        notificationBus.emit('alert', alert);

        // Fan out asynchronously: in-app + email (+ signed outbound webhook for HIGH risk)
        enqueueNotification('fraud.alert', {
          title: `${score.risk} risk payment: ${rupees(data.amount)}`,
          body: score.reason,
          severity: score.risk === 'HIGH' ? 'critical' : 'warning',
          data: { alertId: alert.id, orderId: data.order_id, flags: score.flags },
        });
        console.log(`[webhook] Alert saved: ${score.risk} risk — ${score.reason}`);
      }
    } catch (err) {
      console.error('[webhook] Fraud scoring error:', err);
    }
  }
}
