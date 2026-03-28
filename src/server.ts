// server.ts
// Main Express server. Entry point for the entire backend.
//
// Run with:  npm run dev          (development, hot reload)
//            npm run build && npm start  (production)
//
// Registers:
//   - /api/*          → apiRouter (chat, alerts, health)
//   - /webhook/pinelabs → webhookHandler (Pine Labs events)
//   - Static files from ui/dist in production

import 'dotenv/config';
import express from 'express';
import cors from 'cors';

import { apiRouter } from './routes/api';
import { webhookHandler } from './webhook/handler';
import { purgeExpiredSessions } from './agent/memory';

const app = express();
const PORT = parseInt(process.env.PORT ?? '3001', 10);

// ─── CORS ─────────────────────────────────────────────────────────────────────
// In dev, allow requests from the Vite dev server (port 5173)
// In production, lock this down to your actual frontend domain
app.use(cors({
  origin: process.env.NODE_ENV === 'production'
    ? process.env.FRONTEND_URL
    : ['http://localhost:5173', 'http://localhost:3000'],
  credentials: true,
}));

// ─── IMPORTANT: Webhook route MUST come before express.json() ────────────────
// The webhook handler needs the raw body buffer for signature verification.
// express.raw() captures it as a Buffer without parsing.
app.post(
  '/webhook/pinelabs',
  express.raw({ type: '*/*', limit: '1mb' }),
  webhookHandler
);

// ─── JSON body parser for all other routes ────────────────────────────────────
app.use(express.json({ limit: '512kb' }));

// ─── API routes ───────────────────────────────────────────────────────────────
app.use('/api', apiRouter);

// ─── 404 handler ──────────────────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ success: false, error: 'Not found' });
});

// ─── Global error handler ─────────────────────────────────────────────────────
app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ success: false, error: 'Internal server error' });
});

// ─── Start server ─────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`[server] Running on http://localhost:${PORT}`);
  console.log(`[server] Pine Labs env: ${process.env.PINE_ENV ?? 'UAT'}`);
  console.log(`[server] Bedrock model: ${process.env.BEDROCK_MODEL_ID ?? 'default'}`);
  console.log(`[server] Webhook endpoint: POST /webhook/pinelabs`);
});

// ─── Purge stale sessions every 10 minutes ────────────────────────────────────
setInterval(() => {
  const purged = purgeExpiredSessions();
  if (purged > 0) {
    console.log(`[memory] Purged ${purged} expired sessions`);
  }
}, 10 * 60 * 1000);

export default app;
