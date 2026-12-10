// db/store.ts
// Data persistence layer.
//
// UAT: Uses in-memory Maps — data is lost on server restart (fine for demo).
// Production: Replace each function body with DynamoDB calls.
//             The function signatures stay the same — no other file needs to change.
//
// Collections:
//   transactions — payment history used for fraud context
//   alerts       — fraud alerts shown in the merchant dashboard

import type { Transaction, FraudAlert } from '../shared/types';

// ─── In-memory storage (UAT only) ────────────────────────────────────────────

// merchantId → Transaction[]  (most recent last)
const transactionStore = new Map<string, Transaction[]>();

// alertId → FraudAlert
const alertStore = new Map<string, FraudAlert>();

// ─── Transactions ─────────────────────────────────────────────────────────────

export async function saveTransaction(txn: Transaction): Promise<void> {
  const list = transactionStore.get(txn.merchantId) ?? [];
  list.push(txn);
  // Keep only last 100 per merchant to avoid unbounded memory growth
  if (list.length > 100) list.shift();
  transactionStore.set(txn.merchantId, list);
}

/**
 * Get the N most recent transactions for a merchant.
 * Used to give the fraud scoring LLM historical context.
 */
export async function getRecentTransactions(
  merchantId: string,
  limit: number = 10
): Promise<Transaction[]> {
  const list = transactionStore.get(merchantId) ?? [];
  return list.slice(-limit); // Return the last `limit` items
}

// ─── Fraud alerts ──────────────────────────────────────────────────────────────

export async function saveAlert(alert: FraudAlert): Promise<void> {
  alertStore.set(alert.id, alert);
}

/**
 * Get all alerts for a merchant, most recent first.
 * @param onlyUnacknowledged — if true, filter to unread alerts only
 */
export async function getAlerts(
  merchantId: string,
  onlyUnacknowledged: boolean = false
): Promise<FraudAlert[]> {
  const alerts = Array.from(alertStore.values())
    .filter((a) => a.merchantId === merchantId)
    .filter((a) => !onlyUnacknowledged || !a.acknowledged)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt)); // newest first
  return alerts;
}

/**
 * Mark an alert as acknowledged (merchant has seen it).
 */
export async function acknowledgeAlert(alertId: string, by?: string): Promise<boolean> {
  const alert = alertStore.get(alertId);
  if (!alert) return false;
  alertStore.set(alertId, { ...alert, acknowledged: true, acknowledgedBy: by });
  return true;
}

/**
 * Count unacknowledged alerts for a merchant.
 * Used for the notification badge in the UI.
 */
export async function unacknowledgedAlertCount(merchantId: string): Promise<number> {
  return Array.from(alertStore.values()).filter(
    (a) => a.merchantId === merchantId && !a.acknowledged
  ).length;
}

// ─── Demo seeding ─────────────────────────────────────────────────────────────

/** Clear all transactions/alerts and seed fraud-scoring history from the payment store. */
export function resetStore(seed: Transaction[] = []): void {
  transactionStore.clear();
  alertStore.clear();
  for (const t of seed) {
    const list = transactionStore.get(t.merchantId) ?? [];
    list.push(t);
    transactionStore.set(t.merchantId, list);
  }
  for (const [k, list] of transactionStore) {
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    transactionStore.set(k, list.slice(-100));
  }
}
