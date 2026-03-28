// routes/api.ts
// All HTTP API routes consumed by the frontend.
//
// POST /api/chat           — Send a message to the agent, get a reply
// DELETE /api/chat/:id     — Clear a session's conversation history
// GET  /api/alerts         — Get fraud alerts for a merchant
// POST /api/alerts/:id/ack — Acknowledge (mark as read) a fraud alert
// GET  /api/health         — Health check (used by load balancer / deployment check)

import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';

import { runAgent } from '../agent/index';
import { clearSession, activeSessionCount } from '../agent/memory';
import { getAlerts, acknowledgeAlert, unacknowledgedAlertCount } from '../db/store';
import type { ChatRequest, ApiResponse, ChatResponse } from '../shared/types';

export const apiRouter = Router();

// ─── POST /api/chat ───────────────────────────────────────────────────────────
// The core endpoint. Frontend sends a message, gets back an agent reply.
//
// Body: { sessionId: string, merchantId: string, message: string }
// Response: ChatResponse

apiRouter.post('/chat', async (req, res) => {
  const { sessionId, merchantId, message } = req.body as Partial<ChatRequest>;

  if (!message || typeof message !== 'string' || message.trim().length === 0) {
    const err: ApiResponse<never> = { success: false, error: 'message is required' };
    res.status(400).json(err);
    return;
  }

  // If no sessionId provided, create one (first message in a new conversation)
  const sid = sessionId || uuidv4();
  const mid = merchantId || 'DEMO_MERCHANT'; // fallback for hackathon demo

  try {
    const result = await runAgent(sid, mid, message.trim());
    const ok: ApiResponse<ChatResponse & { sessionId: string }> = {
      success: true,
      data: { ...result, sessionId: sid },
    };
    res.json(ok);
  } catch (err) {
    console.error('[api/chat] Agent error:', err);
    const error: ApiResponse<never> = {
      success: false,
      error: 'The agent encountered an error. Please try again.',
    };
    res.status(500).json(error);
  }
});

// ─── DELETE /api/chat/:sessionId ──────────────────────────────────────────────
// Clear conversation history for a session (user clicks "New chat")

apiRouter.delete('/chat/:sessionId', (req, res) => {
  clearSession(req.params.sessionId);
  res.json({ success: true, data: { cleared: true } });
});

// ─── GET /api/alerts ─────────────────────────────────────────────────────────
// Fetch fraud alerts. Polled by the frontend every 30s.
// Query param: ?merchantId=XXX&unread=true

apiRouter.get('/alerts', async (req, res) => {
  const merchantId = (req.query.merchantId as string) || 'DEMO_MERCHANT';
  const onlyUnread = req.query.unread === 'true';

  try {
    const alerts = await getAlerts(merchantId, onlyUnread);
    const unreadCount = await unacknowledgedAlertCount(merchantId);
    res.json({ success: true, data: { alerts, unreadCount } });
  } catch (err) {
    res.status(500).json({ success: false, error: 'Failed to fetch alerts' });
  }
});

// ─── POST /api/alerts/:id/ack ─────────────────────────────────────────────────
// Mark a fraud alert as acknowledged

apiRouter.post('/alerts/:id/ack', async (req, res) => {
  const ok = await acknowledgeAlert(req.params.id);
  if (!ok) {
    res.status(404).json({ success: false, error: 'Alert not found' });
    return;
  }
  res.json({ success: true, data: { acknowledged: true } });
});

// ─── GET /api/health ─────────────────────────────────────────────────────────

apiRouter.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    activeSessions: activeSessionCount(),
    timestamp: new Date().toISOString(),
  });
});
