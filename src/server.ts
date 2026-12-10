// server.ts
// Main Express server. Entry point for the entire backend.
//
// Run with:  npm run dev   (development, hot reload)
//            npm start     (production — also serves the built React UI)
//
// Registers:
//   - /webhook/pinelabs     → webhookHandler (raw body, HMAC verified)
//   - /api/auth/*           → login / current user
//   - /api/payments/*       → orders, refunds, settlements (RBAC guarded)
//   - /api/notifications/*  → notification feed, delivery log, SSE stream
//   - /api/demo/*           → webhook simulator, reset, audit log
//   - /api/*                → chat, alerts, health
//   - static UI from src/ui/dist when built

import 'dotenv/config';
import path from 'path';
import fs from 'fs';
import express from 'express';
import cors from 'cors';

import { config } from './config';
import { apiRouter } from './routes/api';
import { authRouter } from './routes/auth';
import { paymentsRouter } from './routes/payments';
import { notificationsRouter } from './routes/notifications';
import { demoRouter } from './routes/demo';
import { webhookHandler } from './webhook/handler';
import { resetDemo } from './demo/seed';
import { loadMemory } from './lazy';

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');

// ─── CORS ─────────────────────────────────────────────────────────────────────
// In production the UI is served from this same origin, so CORS only matters in dev.
app.use(cors({
  origin: config.isProduction
    ? config.frontendUrl ?? false
    : ['http://localhost:5173', 'http://localhost:3000'],
  credentials: true,
}));

// ─── IMPORTANT: Webhook route MUST come before express.json() ────────────────
// The webhook handler needs the raw body buffer for signature verification.
app.post('/webhook/pinelabs', express.raw({ type: '*/*', limit: '1mb' }), webhookHandler);

app.use(express.json({ limit: '512kb' }));

// ─── API routes ───────────────────────────────────────────────────────────────
app.use('/api/auth', authRouter);
app.use('/api/payments', paymentsRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/demo', demoRouter);
app.use('/api', apiRouter);

// ─── Static UI (production build) ─────────────────────────────────────────────
const uiDist = path.join(__dirname, 'ui', 'dist');
if (fs.existsSync(uiDist)) {
  app.use(express.static(uiDist));
  app.get(/^\/(?!api|webhook).*/, (_req, res) => res.sendFile(path.join(uiDist, 'index.html')));
}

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
resetDemo();

if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`[server] Running on http://localhost:${config.port}`);
    console.log(`[server] Bedrock: ${config.bedrockEnabled ? config.bedrockModelId : 'offline (demo mode, rule-based fraud scoring)'}`);
    console.log(`[server] Pine Labs: ${config.pineLabsEnabled ? 'live API' : 'simulated provider'}`);
    console.log(`[server] Webhook endpoint: POST /webhook/pinelabs`);
  });

  // Purge stale agent chat sessions every 10 minutes (only when the agent is enabled)
  if (config.bedrockEnabled) {
    setInterval(async () => {
      const { purgeExpiredSessions } = await loadMemory();
      const purged = purgeExpiredSessions();
      if (purged > 0) console.log(`[memory] Purged ${purged} expired sessions`);
    }, 10 * 60 * 1000);
  }
}

export default app;
