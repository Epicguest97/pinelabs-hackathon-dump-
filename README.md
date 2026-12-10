# Merchant Co-pilot: AI payment assistant

Built at the **Pine Labs hackathon**. Merchants type questions in plain language ("why is yesterday's payout short?", "refund ₹500 on this order") and an LLM agent calls payment tools to answer them. It covers three workflows: **payment queries, refunds and settlement analysis**. It also includes HMAC-verified webhooks, fraud scoring, role-based access control and asynchronous notifications.

**Live demo:** https://epicguest97.github.io/pinelabs-hackathon-dump-/ (sign in with one click as admin, analyst or viewer)

The live demo has **no server**. The backend modules in `src/` are bundled into the page and run in your browser: payment logic, HMAC verification, the webhook handler, fraud rules, RBAC and the notification queue. Each visitor gets a private copy of the data. The same code also runs as a normal Express server; see [Run locally](#run-locally).

**Stack:** TypeScript · Node.js · Express · React 19 · Vite · LangChain · AWS Bedrock (Claude 3.5 Sonnet) · Pine Labs Plural API · JWT · Server-Sent Events

> **About the AI chat.** The agent ran on AWS Bedrock credits provided by the hackathon organisers, and those have expired. The agent code is unchanged in [`src/agent/`](src/agent) and comes back when AWS credentials are set. Without them, the app runs in **demo mode**:
> - Every tool the agent called is exposed through the dashboard and runs against a seeded Pine Labs-style data set.
> - Fraud scoring falls back from the LLM to a rule engine that checks the same signals as the LLM prompt.

---

## Verify each feature

| Feature | Try it in the demo | Code |
|---|---|---|
| Payment queries, refunds, settlement analysis | **Payments & refunds**, **Settlements** → “Explain” on the short payout | [`payments/service.ts`](src/payments/service.ts) |
| Tool/function calling + session memory | **AI assistant** page (tool catalog) | [`agent/index.ts`](src/agent/index.ts), [`agent/tools.ts`](src/agent/tools.ts), [`agent/memory.ts`](src/agent/memory.ts), [`agent/prompt.ts`](src/agent/prompt.ts) |
| Webhook-based fraud scoring | **Webhooks & fraud** → send “card testing” or “amount spike” | [`webhook/handler.ts`](src/webhook/handler.ts), [`webhook/fraud.ts`](src/webhook/fraud.ts), [`fraud-rules.ts`](src/webhook/fraud-rules.ts), [`fraud-llm.ts`](src/webhook/fraud-llm.ts) |
| HMAC signature verification | **Webhooks & fraud** → tick “Tamper with payload” → **401** | [`webhook/verify.ts`](src/webhook/verify.ts), [`demo/simulator.ts`](src/demo/simulator.ts) |
| Authentication + RBAC | Sign in as **viewer** and try a refund → **403**. **Overview** shows the permission matrix. | [`auth/`](src/auth) |
| Async notifications + alert delivery | **Notifications**: live SSE feed, plus a per-channel delivery log with retries | [`notifications/queue.ts`](src/notifications/queue.ts), [`routes/notifications.ts`](src/routes/notifications.ts) |

## Architecture

```mermaid
flowchart LR
  UI[React dashboard] -- JWT --> API[Express API]
  API --> RBAC{RBAC guard}
  RBAC --> SVC[payments/service<br/>orders · refunds · settlements]
  Agent[LangChain agent<br/>Bedrock] -. tool calls .-> SVC
  PL[Pine Labs] -- signed webhook --> WH[/webhook/pinelabs/]
  WH -- HMAC verify on raw body --> Store[(transactions)]
  WH -- async --> Fraud[fraud scoring<br/>LLM or rules]
  Fraud --> Alerts[(alerts)]
  Fraud --> Q[notification queue]
  SVC --> Q
  Q -- retry + backoff --> InApp[in-app / SSE]
  Q --> Email[email]
  Q --> Out[signed outbound webhook]
  InApp --> UI
```

**Webhook path.** `express.raw()` captures the body before any JSON parsing. The HMAC-SHA256 signature is checked with `crypto.timingSafeEqual`. The handler returns 200 immediately and runs persistence, fraud scoring and alerting after the response, so Pine Labs never retries because of a slow LLM call.

**RBAC.** Roles map to permissions (`refunds:create`, `settlements:analyze`, …) and routes check permissions rather than roles. Each request re-reads the role from the user store instead of trusting the token. Denied requests are written to an audit log. The agent only receives money-moving tools when the user's role allows them, so a read-only user can't prompt the LLM into issuing a refund.

| | viewer | analyst | admin |
|---|:-:|:-:|:-:|
| Read payments, settlements, alerts | ✓ | ✓ | ✓ |
| Analyse settlements, simulate webhooks, ack alerts | | ✓ | ✓ |
| Refunds, cancellations, audit log | | | ✓ |

**Notifications.** Producers call `enqueueNotification()` and return immediately. Each notification fans out to one job per channel (HIGH risk goes to in-app, email and a signed outbound webhook). A background worker retries failures with exponential backoff (800 ms, 1.6 s, 3.2 s). The simulated email provider fails about 35% of first attempts, so the retries are visible in the demo.

## Run locally

```bash
npm install
npm run build        # builds the React UI into src/ui/dist
npm start            # http://localhost:3001
```

For development, run `npm run dev` (API with hot reload) and `npm run dev:ui` (Vite on :5173, which proxies `/api`). To work on the no-server version, run `npm run dev:static`.

```bash
npm test             # unit tests: HMAC verification, fraud rules, RBAC, refunds/settlements
npm run typecheck
```

Send a signed webhook by hand:

```bash
BODY='{"event_id":"evt_1","event_type":"payment.captured","created_at":"2026-01-01T10:00:00Z","merchant_id":"DEMO_MERCHANT","data":{"order_id":"v1-2601011000-aa-ABC123","payment_id":"p1","amount":4850000,"currency":"INR","payment_method":"CARD","status":"CAPTURED","customer_id":"c1"}}'
SIG=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac 'demo_webhook_secret_change_me' -hex | awk '{print $NF}')
curl -i localhost:3001/webhook/pinelabs -H "X-Pine-Signature: $SIG" -d "$BODY"            # 200
curl -i localhost:3001/webhook/pinelabs -H "X-Pine-Signature: $SIG" -d "${BODY/4850000/1}"  # 401
```

## Deploy

**Static demo (no server):** [`.github/workflows/pages.yml`](.github/workflows/pages.yml) builds the site and publishes it to GitHub Pages on every push to `main`. In the browser build, [`src/ui/src/static/backend.ts`](src/ui/src/static/backend.ts) answers the `/api` routes by calling the backend modules directly. Node's `crypto` and `Buffer` are swapped for browser equivalents in [`node-crypto.ts`](src/ui/src/static/node-crypto.ts). To build it yourself, run `npm run build:static`.

**With a server:** [`render.yaml`](render.yaml) deploys the Express app as one web service. On Render, choose **New → Blueprint** and select this repo. Every environment variable is optional; see [`.env.example`](.env.example). Set the AWS and Pine Labs variables to switch the agent and LLM fraud scoring back on.

## Project layout

```
src/
  agent/          LangChain agent, tools, system prompt, per-session memory (needs Bedrock)
  auth/           JWT, scrypt password hashing, RBAC permissions, audit log
  payments/       order/refund/settlement logic + seeded Pine Labs-style data
  webhook/        HMAC verification, webhook handler, fraud scoring (LLM + rules)
  notifications/  async queue, channel adapters, SSE event bus
  routes/         Express routers
  demo/           webhook simulator and data reset
  ui/             React + Vite dashboard
    src/static/   in-browser backend + Node shims for the no-server build
docs/             original hackathon brief and Pine Labs API notes
```
