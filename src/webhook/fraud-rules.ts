// webhook/fraud-rules.ts
// Deterministic fraud/anomaly scorer. It encodes the same signals that
// FRAUD_SCORING_PROMPT asks the LLM to check, so the pipeline keeps working
// (and is unit-testable) without Bedrock.

import type { FraudScore, PineEvent, PinePaymentData, Transaction } from '../shared/types';

const HIGH_FLAGS = new Set(['amount_spike', 'card_testing_pattern', 'rapid_repeat_customer', 'large_round_amount']);
const TEN_MIN = 10 * 60 * 1000;

const REASONS: Record<string, string> = {
  amount_spike: 'amount is more than 3× the recent average',
  card_testing_pattern: 'multiple failures followed by a success from the same customer within 10 minutes',
  rapid_repeat_customer: 'more than 3 transactions from the same customer within 10 minutes',
  large_round_amount: 'large round-number amount (₹1,00,000+) with no comparable history',
  unusual_payment_method: 'payment method not seen in recent history',
  odd_hour_ist: 'transaction between 12am and 5am IST',
};

export function scoreFraudByRules(event: PineEvent, history: Transaction[]): FraudScore {
  const data = event.data as PinePaymentData;
  const flags: string[] = [];
  const createdMs = new Date(event.created_at).getTime();
  // Exclude the event itself if it has already been persisted.
  const past = history.filter((t) => t.orderId !== data.order_id);

  // 1. Amount spike vs recent average of successful payments
  const captured = past.filter((t) => t.status === 'CAPTURED');
  if (captured.length >= 3) {
    const avg = captured.reduce((s, t) => s + t.amount, 0) / captured.length;
    if (data.amount > avg * 3) flags.push('amount_spike');
  }

  // 2. Card testing: ≥2 failures then success, same customer, within 10 minutes
  const sameCustomerRecent = data.customer_id
    ? past.filter((t) => t.customerId === data.customer_id && createdMs - new Date(t.createdAt).getTime() <= TEN_MIN)
    : [];
  if (event.event_type === 'payment.captured' && sameCustomerRecent.filter((t) => t.status === 'FAILED').length >= 2) {
    flags.push('card_testing_pattern');
  }

  // 3. Rapid repeat: >3 transactions from same customer within 10 minutes (including this one)
  if (sameCustomerRecent.length + 1 > 3) flags.push('rapid_repeat_customer');

  // 4. Unusual payment method
  if (past.length >= 5 && !past.some((t) => t.paymentMethod === data.payment_method)) {
    flags.push('unusual_payment_method');
  }

  // 5. 12am–5am IST (UTC+5:30)
  const istHour = new Date(createdMs + 330 * 60_000).getUTCHours();
  if (istHour < 5) flags.push('odd_hour_ist');

  // 6. Large round amount with no history of similar size
  const rupees = data.amount / 100;
  if (rupees >= 100_000 && rupees % 10_000 === 0 && !past.some((t) => t.amount >= data.amount * 0.5)) {
    flags.push('large_round_amount');
  }

  const unique = Array.from(new Set(flags));
  const risk = unique.some((f) => HIGH_FLAGS.has(f)) ? 'HIGH' : unique.length ? 'MEDIUM' : 'LOW';
  const reason = unique.length
    ? `Flagged because ${unique.map((f) => REASONS[f]).join('; ')}.`
    : 'Consistent with this merchant’s recent payment pattern.';

  return { risk, reason, flags: unique };
}
