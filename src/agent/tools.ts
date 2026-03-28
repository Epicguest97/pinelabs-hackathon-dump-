// agent/tools.ts
// Custom LangChain tools that extend the Pine Labs agent toolkit.
// The toolkit gives us: createOrder, getOrder, cancelOrder, createRefund.
// We add: getSettlements, getSettlementByUTR, summariseTransactions.
//
// Each tool follows the LangChain DynamicStructuredTool pattern:
//   name        → what the LLM uses to call it
//   description → what the LLM reads to decide WHEN to call it (be specific here)
//   schema      → Zod schema for input validation
//   func        → async function that does the actual work

import { DynamicStructuredTool } from 'langchain/tools';
import { z } from 'zod';

// Base URL switches based on PINE_ENV environment variable
const BASE_URL =
  process.env.PINE_ENV === 'PRODUCTION'
    ? 'https://api.pluralpay.in/api/pay/v1'
    : 'https://pluraluat.v2.pinepg.in/api/pay/v1';

// Helper: get a fresh access token.
// In production the toolkit handles this, but for our custom tools we manage it here.
let cachedToken: { token: string; expiresAt: number } | null = null;

async function getAccessToken(): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 30_000) {
    return cachedToken.token;
  }

  const res = await fetch(`${BASE_URL}/auth/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: process.env.PINE_CLIENT_ID,
      client_secret: process.env.PINE_CLIENT_SECRET,
    }),
  });

  if (!res.ok) {
    throw new Error(`Pine Labs auth failed: ${res.status}`);
  }

  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + data.expires_in * 1000,
  };

  return cachedToken.token;
}

async function pineGet(path: string): Promise<unknown> {
  const token = await getAccessToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Pine Labs API error ${res.status}: ${text}`);
  }
  return res.json();
}

// ─── Tool: Get settlements by date range ─────────────────────────────────────

export const getSettlementsTool = new DynamicStructuredTool({
  name: 'getSettlements',
  description: `Fetch settlement reports for a given date range.
Use this when the merchant asks about settlements, payouts, or reconciliation.
Examples: "show settlements for this week", "why is my March payout short",
"what orders were included in yesterday's settlement".
Returns a list of settlement records with amounts and UTR numbers.`,
  schema: z.object({
    from_date: z.string().describe('Start date in YYYY-MM-DD format'),
    to_date: z.string().describe('End date in YYYY-MM-DD format'),
  }),
  func: async ({ from_date, to_date }) => {
    try {
      const data = await pineGet(
        `/settlements?from_date=${from_date}&to_date=${to_date}`
      );
      return JSON.stringify(data, null, 2);
    } catch (err) {
      return `Error fetching settlements: ${(err as Error).message}`;
    }
  },
});

// ─── Tool: Get settlement by UTR ─────────────────────────────────────────────

export const getSettlementByUTRTool = new DynamicStructuredTool({
  name: 'getSettlementByUTR',
  description: `Look up a specific bank settlement using a UTR (Unique Transaction Reference) number.
Use this when the merchant provides a UTR number from their bank statement and wants to
know which orders were included in that settlement.
UTR numbers look like: SBIN12345678901 or HDFC0001234567890.`,
  schema: z.object({
    utr: z.string().describe('The UTR number from the bank statement'),
  }),
  func: async ({ utr }) => {
    try {
      const data = await pineGet(`/settlements/utr/${utr}`);
      return JSON.stringify(data, null, 2);
    } catch (err) {
      return `Error fetching settlement by UTR: ${(err as Error).message}`;
    }
  },
});

// ─── Tool: Summarise recent transactions ─────────────────────────────────────

export const summariseTransactionsTool = new DynamicStructuredTool({
  name: 'summariseTransactions',
  description: `Fetch and summarise recent transactions for a merchant.
Use this for performance questions: "how did we do this week", "what's our success rate",
"how much revenue in the last 7 days", "compare this week to last week".
Also useful to provide context before analysing anomalies.`,
  schema: z.object({
    days: z
      .number()
      .min(1)
      .max(90)
      .describe('Number of past days to summarise (e.g. 7 for last week)'),
    merchant_order_reference: z
      .string()
      .optional()
      .describe('Optional: filter by a specific merchant order reference prefix'),
  }),
  func: async ({ days, merchant_order_reference }) => {
    try {
      const to = new Date();
      const from = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
      const fromStr = from.toISOString().split('T')[0];
      const toStr = to.toISOString().split('T')[0];

      // Fetch orders in range
      const path = merchant_order_reference
        ? `/orders?from_date=${fromStr}&to_date=${toStr}&merchant_order_reference=${merchant_order_reference}`
        : `/orders?from_date=${fromStr}&to_date=${toStr}`;

      const data = (await pineGet(path)) as {
        orders?: Array<{ status: string; amount: number; payment_method?: string }>;
      };

      const orders = data.orders ?? [];

      // Compute summary stats
      const total = orders.length;
      const successful = orders.filter((o) => o.status === 'CAPTURED').length;
      const failed = orders.filter((o) => o.status === 'FAILED').length;
      const revenue = orders
        .filter((o) => o.status === 'CAPTURED')
        .reduce((sum, o) => sum + o.amount, 0);

      const summary = {
        period: `${fromStr} to ${toStr}`,
        total_orders: total,
        successful_payments: successful,
        failed_payments: failed,
        success_rate_pct: total > 0 ? ((successful / total) * 100).toFixed(1) : '0',
        total_revenue_paise: revenue,
        total_revenue_rupees: (revenue / 100).toFixed(2),
        raw_orders: orders.slice(0, 20), // cap to avoid token overflow
      };

      return JSON.stringify(summary, null, 2);
    } catch (err) {
      return `Error summarising transactions: ${(err as Error).message}`;
    }
  },
});

// Export all custom tools as an array for easy injection into the agent
export const customTools = [
  getSettlementsTool,
  getSettlementByUTRTool,
  summariseTransactionsTool,
];
