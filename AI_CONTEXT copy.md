# AI_CONTEXT.md — Merchant Co-pilot: Full Project Brief

> Read this entire file before writing any code. This is the single source of truth
> for what we're building, why, and how every piece connects.

---

## 1. What this project is

A **merchant payment intelligence agent** built for the Pine Labs hackathon.

A merchant (e.g. a Swiggy franchise owner, a D2C brand) opens a chat UI and types
natural language queries about their payments business. An LLM-powered agent interprets
the query, calls the right Pine Labs API, and replies in plain English.

**Simultaneously**, a webhook listener runs in the background. Every time Pine Labs fires
a payment event (payment captured, payment failed, refund processed), the agent feeds
that event into a fraud/anomaly detector powered by the same LLM. If something looks
suspicious, the merchant gets an alert.

Two modes, one agent brain:
- **Conversational mode** — merchant asks → agent answers / acts
- **Reactive mode** — Pine Labs fires event → agent judges → alert if needed

---

## 2. The hackathon problem statement

Pine Labs (fintech payment gateway, India) gave three directions:
1. AI agents that build carts and complete purchases
2. Merchant agents for reconciliation, fraud detection, refunds
3. Consumer agents for subscriptions, mandates, spend optimisation

We chose direction **2** because it uses the widest set of Pine Labs APIs and is the
most demo-friendly (you can show a live conversation).

---

## 3. Pine Labs API overview

Base URL (UAT/sandbox): `https://pluraluat.v2.pinepg.in/api/pay/v1`

Authentication: OAuth2 bearer token. Call `POST /auth/token` with `client_id` +
`client_secret` to get a short-lived access token. The agent toolkit handles this
automatically.

### APIs we use

| API group      | Key endpoints                              | What we use it for                        |
|----------------|--------------------------------------------|-------------------------------------------|
| Orders         | POST /orders, GET /orders/:id, PUT cancel  | Create, look up, cancel orders            |
| Payments       | GET payment status, UPI/card flows         | Check payment state                       |
| Refunds        | POST /payments/refund                      | Issue refunds from chat                   |
| Settlements    | GET /settlements, GET /settlements/:utr    | Reconciliation queries                    |
| Webhooks       | Inbound POST to our server                 | Real-time event stream for fraud loop     |
| Subscriptions  | Plans, pause, cancel                       | (stretch goal) subscription management   |

### Pine Labs Agent Toolkit (the key shortcut)

Pine Labs officially published an npm package that wraps their APIs as LLM-callable tools:

```
npm install @plural_pinelabs/agent-toolkit
```

Import path for LangChain (what we use with Bedrock):
```
@plural_pinelabs/agent-toolkit/langchain
```

Available tools out of the box: `createOrder`, `getOrder`, `cancelOrder`, `createRefund`

We extend these with custom tools for settlements and fraud scoring.

### Webhook signature verification

Pine Labs signs every webhook POST with an HMAC-SHA256 signature in the header
`X-Pine-Signature`. We must verify this before processing any event.

```typescript
import crypto from 'crypto';
function verifySignature(payload: string, signature: string, secret: string): boolean {
  const expected = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex');
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
```

---

## 4. AWS Bedrock integration

We use AWS Bedrock as the LLM provider instead of OpenAI, because it's provided to us
in the hackathon and runs on AWS infrastructure.

Model: `anthropic.claude-3-5-sonnet-20241022-v2:0` (or `amazon.titan-text-express-v1`
as fallback — check what's enabled in your Bedrock console region).

We connect Bedrock to LangChain using `@langchain/community/llms/bedrock` (or
`@langchain/aws` if available). This lets the PineLabs agent toolkit work with Bedrock
the same way it would work with OpenAI.

```typescript
import { BedrockChat } from '@langchain/community/chat_models/bedrock';

const llm = new BedrockChat({
  model: 'anthropic.claude-3-5-sonnet-20241022-v2:0',
  region: process.env.AWS_REGION ?? 'ap-south-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
});
```

---

## 5. System architecture (how the pieces fit)

```
┌─────────────────────────────────────────────────────────────┐
│                        Frontend (UI layer)                   │
│   React chat UI  →  POST /api/chat  →  Express server        │
└─────────────────────────────────┬───────────────────────────┘
                                  │
┌─────────────────────────────────▼───────────────────────────┐
│                       Agent core (agent/)                    │
│                                                              │
│   agent/index.ts        ← Wires Bedrock LLM + toolkit tools  │
│   agent/tools.ts        ← Custom tools (settlements, fraud)  │
│   agent/prompt.ts       ← System prompt for the LLM          │
│   agent/memory.ts       ← Conversation history per session   │
└─────────────────────────────────┬───────────────────────────┘
                                  │
       ┌──────────────────────────┼──────────────────────────┐
       │                          │                          │
┌──────▼──────┐        ┌──────────▼──────────┐   ┌──────────▼──────┐
│ Pine Labs   │        │  Webhook listener    │   │  State / DB     │
│ Agent       │        │  (webhook/)          │   │  (db/)          │
│ Toolkit     │        │                      │   │                 │
│ createOrder │        │  webhook/handler.ts  │   │  DynamoDB or    │
│ getOrder    │        │  webhook/verify.ts   │   │  in-memory Map  │
│ cancelOrder │        │  webhook/fraud.ts    │   │  for UAT        │
│ createRefund│        │                      │   │                 │
└──────┬──────┘        └──────────┬───────────┘   └─────────────────┘
       │                          │
┌──────▼──────────────────────────▼───────────────────────────┐
│                    Pine Labs APIs (UAT)                       │
│         pluraluat.v2.pinepg.in/api/pay/v1                    │
│   Orders | Payments | Refunds | Settlements | Webhooks       │
└─────────────────────────────────────────────────────────────┘
```

---

## 6. File-by-file explanation

### `agent/index.ts`
The main agent entry point. Exported function: `runAgent(sessionId, userMessage) → string`

- Creates (or retrieves from memory) a LangChain `AgentExecutor` for the session
- Injects the system prompt from `agent/prompt.ts`
- Passes tools from both the Pine Labs toolkit AND our custom tools in `agent/tools.ts`
- Runs the user message through the executor
- Returns the final text response

### `agent/tools.ts`
Defines custom LangChain `DynamicStructuredTool` instances that are NOT in the Pine Labs
toolkit but that we need:
- `getSettlementsTool` — calls GET /settlements with date range params
- `getSettlementByUTRTool` — looks up a specific UTR number
- `summariseTransactionsTool` — fetches last N orders and summarises them

### `agent/prompt.ts`
The system prompt string. Critical — this is what makes the agent behave well.
It must tell the LLM: what it is, what tools it has, when to confirm before acting,
how to handle ambiguous queries, and how to format responses.

### `agent/memory.ts`
Session-scoped conversation memory. Uses a `Map<sessionId, BufferMemory>` so each
merchant browser tab gets its own history. Cleared after 30 minutes of inactivity.

### `webhook/handler.ts`
Express route: `POST /webhook/pinelabs`
1. Reads raw body (must use `express.raw()` for signature verification)
2. Calls `verify.ts` to check HMAC signature
3. Parses event type and payload
4. Passes to `fraud.ts` for LLM scoring
5. If HIGH risk → stores alert in DB, sends notification
6. Returns 200 immediately (Pine Labs retries on non-200)

### `webhook/verify.ts`
Pure function: `verifySignature(rawBody, headerSig, secret) → boolean`
Uses `crypto.timingSafeEqual` to prevent timing attacks.

### `webhook/fraud.ts`
`scoreFraud(event, recentTransactions) → { risk: 'LOW'|'MEDIUM'|'HIGH', reason: string }`

Builds a structured prompt with:
- The incoming event (amount, merchant, payment method, time)
- Last 10 transactions for this merchant (from DB)
- Asks Bedrock: "Is this anomalous? Why?"
- Parses JSON response with risk score and reason

### `db/store.ts`
Thin abstraction over storage. In UAT we use an in-memory Map. Swap for DynamoDB
in production by changing only this file.

Functions: `saveTransaction`, `getRecentTransactions`, `saveAlert`, `getAlerts`

### `ui/src/Chat.tsx`
Simple React component. State: `messages[]`, `input`, `loading`.
On submit: POST to `/api/chat`, append response to messages.
Shows a badge if any unread fraud alerts exist (polled from GET /api/alerts).

### `shared/types.ts`
All TypeScript types shared across agent, webhook, and UI:
`PineEvent`, `Transaction`, `FraudAlert`, `ChatMessage`, `RiskLevel`

---

## 7. Key environment variables

```env
# Pine Labs
PINE_CLIENT_ID=your_client_id_from_dashboard
PINE_CLIENT_SECRET=your_client_secret_from_dashboard
PINE_WEBHOOK_SECRET=your_webhook_signing_secret
PINE_ENV=UAT

# AWS
AWS_ACCESS_KEY_ID=
AWS_SECRET_ACCESS_KEY=
AWS_REGION=ap-south-1

# App
PORT=3001
SESSION_SECRET=any_random_string
```

---

## 8. The system prompt (copy into agent/prompt.ts)

```
You are a merchant payment intelligence assistant integrated with Pine Labs payment gateway.

You help merchants understand and manage their payment operations through natural conversation.

## Your capabilities
You have access to these tools:
- createOrder: Create a new payment order
- getOrder: Look up an order by ID
- cancelOrder: Cancel a pending order
- createRefund: Issue a refund for a completed payment
- getSettlements: Fetch settlement reports by date range
- getSettlementByUTR: Look up a specific settlement by UTR number
- summariseTransactions: Get a summary of recent transactions

## Rules you must follow
1. ALWAYS ask for explicit confirmation before executing createRefund or cancelOrder.
   Say exactly: "To confirm: you want me to [action]. Reply YES to proceed."
2. When a merchant asks about settlement discrepancies, fetch settlements AND recent orders
   and compare them before responding.
3. If you cannot find an order or the ID looks wrong, say so clearly — do not guess.
4. Format currency as ₹X,XXX.XX (Indian Rupees).
5. Keep responses concise. Use bullet points for lists of transactions.
6. If a query is outside payment operations, politely redirect.

## Tone
Professional but conversational. You are a knowledgeable assistant, not a chatbot.
```

---

## 9. The fraud scoring prompt (copy into webhook/fraud.ts)

```
You are a payment fraud detection engine. Analyse the following transaction event
and determine if it is anomalous compared to the merchant's recent history.

INCOMING EVENT:
{event_json}

RECENT TRANSACTIONS (last 10):
{history_json}

Respond ONLY with a JSON object in this exact format, no other text:
{
  "risk": "LOW" | "MEDIUM" | "HIGH",
  "reason": "One sentence explaining your assessment",
  "flags": ["flag1", "flag2"]  // specific anomalies found, empty array if none
}

Consider these signals:
- Amount significantly higher than merchant's average
- Unusual payment method for this merchant
- Multiple failures followed by a success (card testing pattern)
- Transaction at unusual hour (before 6am or after 11pm IST)
- Rapid repeat transactions from same customer
```

---

## 10. Demo script for the hackathon presentation

Show these 5 things in order:

1. **"Show me today's failed payments"** — agent calls getOrder or settlements, returns
   a table of failed txns. Shows: agent understands intent, calls right tool.

2. **"Refund order PL-20250314-001"** — agent asks for confirmation first (shows safety).
   Merchant says YES. Agent calls createRefund. Shows: tool execution, confirmation flow.

3. **"Why is my settlement for March 12 short by ₹4,200?"** — agent calls getSettlements
   for March 12, cross-references orders, gives an explanation. Shows: multi-step reasoning.

4. **Trigger a test webhook** — use Pine Labs UAT to fire a `payment.failed` event for
   an unusually large amount. Show the fraud alert appearing in the UI in real time.
   Shows: webhook loop, Bedrock fraud reasoning.

5. **"Summarise this week's performance"** — agent aggregates orders and settlements,
   gives a plain-English summary with numbers. Shows: business intelligence capability.

---

## 11. What NOT to do (common mistakes)

- Do NOT use `express.json()` on the webhook route — you need raw body for signature
  verification. Use `express.raw({ type: 'application/json' })` on that route only.
- Do NOT store the conversation history on the client side — keep it server-side in
  `agent/memory.ts` indexed by sessionId.
- Do NOT call Pine Labs APIs directly — always go through the agent toolkit or the
  custom tools in `agent/tools.ts`. This keeps auth token refresh in one place.
- Do NOT skip confirmation for refunds/cancellations in the demo — judges will test this.
- Do NOT hardcode the Pine Labs base URL — read from `PINE_ENV` env var.

---

## 12. Stretch goals (if time allows)

- Add a `/dashboard` route showing fraud alerts with risk badges
- Support "pause all subscriptions" using the Subscriptions API
- Add a voice input button (Web Speech API → same chat endpoint)
- Export settlement reconciliation as CSV

---

*Last updated: Pine Labs Hackathon, March 2025*
*Stack: Node.js + TypeScript, React, LangChain, AWS Bedrock, Pine Labs Agent Toolkit*
