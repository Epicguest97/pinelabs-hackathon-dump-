# Merchant Co-pilot — Pine Labs Hackathon

AI-powered payment operations assistant for Pine Labs merchants.

## What it does

- **Conversational agent** — merchants chat in natural language to query payments,
  issue refunds, check settlements, and get business insights
- **Real-time fraud detection** — webhook listener feeds every payment event to AWS
  Bedrock, which scores anomalies and fires alerts to the merchant

## Quick start

### 1. Clone and install

```bash
git clone <your-repo>
cd merchant-copilot
npm install
```

### 2. Set up credentials

```bash
cp .env.example .env
```

Edit `.env` and fill in:
- `PINE_CLIENT_ID` + `PINE_CLIENT_SECRET` — from https://dashboardv2.pluralonline.com
- `AWS_ACCESS_KEY_ID` + `AWS_SECRET_ACCESS_KEY` — provided by hackathon organisers
- `PINE_WEBHOOK_SECRET` — set this in the Pine Labs dashboard webhook settings

### 3. Run in development

```bash
npm run dev
```

Server starts at http://localhost:3001

### 4. Test the agent (without the UI)

```bash
curl -X POST http://localhost:3001/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Show me recent failed payments", "merchantId": "DEMO_MERCHANT"}'
```

### 5. Test the webhook locally

Use [ngrok](https://ngrok.com) to expose your local server:

```bash
ngrok http 3001
```

Add the ngrok URL + `/webhook/pinelabs` to your Pine Labs UAT dashboard webhook settings.

## Project structure

```
src/
├── server.ts           ← Express entry point
├── shared/
│   └── types.ts        ← All TypeScript types
├── agent/
│   ├── index.ts        ← Agent executor (Bedrock + tools + memory)
│   ├── tools.ts        ← Custom Pine Labs tools (settlements etc)
│   ├── prompt.ts       ← System prompt + fraud scoring prompt
│   └── memory.ts       ← Session-scoped conversation memory
├── webhook/
│   ├── handler.ts      ← POST /webhook/pinelabs route
│   ├── verify.ts       ← HMAC signature verification
│   └── fraud.ts        ← Bedrock anomaly scoring
├── db/
│   └── store.ts        ← In-memory store (swap for DynamoDB)
├── routes/
│   └── api.ts          ← /api/chat, /api/alerts, /api/health
└── ui/
    └── src/
        └── Chat.tsx    ← React chat component
```

## API reference

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/chat` | Send a message, get agent reply |
| DELETE | `/api/chat/:sessionId` | Clear conversation history |
| GET | `/api/alerts` | Get fraud alerts |
| POST | `/api/alerts/:id/ack` | Acknowledge an alert |
| GET | `/api/health` | Health check |
| POST | `/webhook/pinelabs` | Pine Labs event receiver |

## Hackathon demo script

1. "Show me today's failed payments"
2. "Refund order [paste a real order ID from UAT]"
3. "Why is my settlement for yesterday short?"
4. Trigger a test webhook → show fraud alert appearing
5. "Summarise this week's performance"

## Read first

See `AI_CONTEXT.md` for the full project brief — that file is the single source of
truth for the architecture, all API details, and the fraud scoring logic.
