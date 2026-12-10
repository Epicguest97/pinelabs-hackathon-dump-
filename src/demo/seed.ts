// demo/seed.ts
// Resets all in-memory state to the seeded demo dataset.

import { seedPayments, paymentStore } from '../payments/store';
import { resetStore } from '../db/store';
import { clearNotifications } from '../notifications/queue';
import { clearAudit } from '../auth/audit';
import type { Transaction } from '../shared/types';

export function resetDemo(): void {
  seedPayments();
  const history: Transaction[] = paymentStore
    .orders()
    .filter((o) => o.status !== 'PENDING' && o.status !== 'CANCELLED')
    .map((o) => ({
      id: `txn_${o.orderId}`,
      orderId: o.orderId,
      merchantId: o.merchantId,
      amount: o.amount,
      currency: o.currency,
      paymentMethod: o.paymentMethod,
      status: o.status === 'FAILED' ? 'FAILED' : 'CAPTURED',
      createdAt: o.createdAt,
      customerId: o.customerId,
    }));
  resetStore(history);
  clearNotifications();
  clearAudit();
}
