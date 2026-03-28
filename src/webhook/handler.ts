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

  const secret = process.env.PINE_WEBHOOK_SECRET!;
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
  }

  // 6. Run fraud scoring on payment events
  if (
    event.event_type === 'payment.captured' ||
    event.event_type === 'payment.failed'
  ) {
    try {
      const score = await scoreFraud(event);
      console.log(`[webhook] Fraud score for ${event.event_id}: ${score.risk} — ${score.reason}`);

      // 7. If HIGH or MEDIUM risk, save an alert
      if (score.risk === 'HIGH' || score.risk === 'MEDIUM') {
        const data = event.data as { amount: number; currency: string };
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
        };
        await saveAlert(alert);

        // TODO: For production — send push notification, email, or WhatsApp alert here
        // Example: await sendWhatsAppAlert(alert);
        console.log(`[webhook] Alert saved: ${score.risk} risk — ${score.reason}`);
      }
    } catch (err) {
      console.error('[webhook] Fraud scoring error:', err);
    }
  }
}
