// routes/api.ts
// Core HTTP API routes consumed by the frontend.
//
// POST   /api/chat           — Send a message to the agent, get a reply (requires Bedrock)
// DELETE /api/chat/:id       — Clear a session's conversation history
// GET    /api/alerts         — Get fraud alerts for the caller's merchant
// POST   /api/alerts/:id/ack — Acknowledge (mark as read) a fraud alert
// GET    /api/health         — Health check (used by load balancer / deployment check)
//
// The agent module (LangChain + Bedrock) is imported lazily so the server runs
// without AWS credentials; in that mode /api/chat responds 503.

import { Router } from 'express';
import { v4 as uuidv4 } from 'uuid';

import { config } from '../config';
import { requireAuth, requirePermission } from '../auth/middleware';
import { recordAudit } from '../auth/audit';
import { getAlerts, acknowledgeAlert, unacknowledgedAlertCount } from '../db/store';
import { loadAgent, loadMemory } from '../lazy';
import type { ChatRequest, ApiResponse, ChatResponse } from '../shared/types';

export const apiRouter = Router();

const AGENT_OFFLINE =
  'The AI assistant ran on AWS Bedrock credits provided for the hackathon, which have since expired. ' +
  'Every workflow it orchestrated (payment queries, refunds, settlement analysis) is available from the dashboard.';

// ─── POST /api/chat ───────────────────────────────────────────────────────────
// Body: { sessionId: string, message: string }

apiRouter.post('/chat', requireAuth, async (req, res) => {
  if (!config.bedrockEnabled) {
    res.status(503).json({ success: false, error: AGENT_OFFLINE, code: 'AGENT_OFFLINE' });
    return;
  }

  const { sessionId, message } = req.body as Partial<ChatRequest>;
  if (!message || typeof message !== 'string' || message.trim().length === 0) {
    const err: ApiResponse<never> = { success: false, error: 'message is required' };
    res.status(400).json(err);
    return;
  }

  const sid = sessionId || uuidv4();
  try {
    const { runAgent } = await loadAgent();
    const result = await runAgent(sid, req.user!.merchantId, message.trim(), req.user!.role);
    const ok: ApiResponse<ChatResponse & { sessionId: string }> = {
      success: true,
      data: { ...result, sessionId: sid },
    };
    res.json(ok);
  } catch (err) {
    console.error('[api/chat] Agent error:', err);
    res.status(500).json({ success: false, error: 'The agent encountered an error. Please try again.' });
  }
});

// ─── DELETE /api/chat/:sessionId ──────────────────────────────────────────────

apiRouter.delete('/chat/:sessionId', requireAuth, async (req, res) => {
  if (config.bedrockEnabled) {
    const { clearSession } = await loadMemory();
    clearSession(req.params.sessionId);
  }
  res.json({ success: true, data: { cleared: true } });
});

// ─── GET /api/alerts ─────────────────────────────────────────────────────────
// Query param: ?unread=true. Merchant scope comes from the authenticated user.

apiRouter.get('/alerts', requireAuth, requirePermission('alerts:read'), async (req, res) => {
  const merchantId = req.user!.merchantId;
  const onlyUnread = req.query.unread === 'true';
  try {
    const alerts = await getAlerts(merchantId, onlyUnread);
    const unreadCount = await unacknowledgedAlertCount(merchantId);
    res.json({ success: true, data: { alerts, unreadCount } });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to fetch alerts' });
  }
});

// ─── POST /api/alerts/:id/ack ─────────────────────────────────────────────────

apiRouter.post('/alerts/:id/ack', requireAuth, requirePermission('alerts:ack'), async (req, res) => {
  const alerts = await getAlerts(req.user!.merchantId);
  if (!alerts.some((a) => a.id === req.params.id)) {
    res.status(404).json({ success: false, error: 'Alert not found' });
    return;
  }
  await acknowledgeAlert(req.params.id, req.user!.email);
  recordAudit({ actor: req.user!.email, role: req.user!.role, action: 'ALERT_ACK', outcome: 'ALLOWED', detail: req.params.id });
  res.json({ success: true, data: { acknowledged: true } });
});

// ─── GET /api/health ─────────────────────────────────────────────────────────

apiRouter.get('/health', async (_req, res) => {
  let activeSessions = 0;
  if (config.bedrockEnabled) {
    const { activeSessionCount } = await loadMemory();
    activeSessions = activeSessionCount();
  }
  res.json({
    status: 'ok',
    mode: config.bedrockEnabled ? 'full' : 'demo',
    activeSessions,
    timestamp: new Date().toISOString(),
  });
});
