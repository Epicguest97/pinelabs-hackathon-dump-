// routes/demo.ts
// Demo-only helpers (not part of the original merchant-facing API).
//
// POST /api/demo/webhook  { scenario, tamper } — sign + send Pine Labs events to /webhook/pinelabs
// GET  /api/demo/scenarios
// POST /api/demo/reset    — re-seed all in-memory data (admin)
// GET  /api/demo/audit    — audit log (admin)
// GET  /api/demo/status   — which integrations are live vs simulated

import { Router } from 'express';
import { requireAuth, requirePermission } from '../auth/middleware';
import { recordAudit, listAudit } from '../auth/audit';
import { buildScenario, deliverEvents, isScenario, SCENARIOS } from '../demo/simulator';
import { resetDemo } from '../demo/seed';
import { config } from '../config';

export const demoRouter = Router();

demoRouter.get('/status', (_req, res) => {
  res.json({
    success: true,
    data: {
      bedrock: config.bedrockEnabled ? 'live' : 'offline',
      pineLabs: config.pineLabsEnabled ? 'live' : 'simulated',
      fraudScoring: config.bedrockEnabled ? 'bedrock-llm' : 'rule-engine',
      outboundWebhook: config.notifyWebhookUrl ? 'live' : 'simulated',
    },
  });
});

demoRouter.use(requireAuth);

demoRouter.get('/scenarios', (_req, res) => {
  res.json({ success: true, data: { scenarios: SCENARIOS } });
});

demoRouter.post('/webhook', requirePermission('webhooks:simulate'), async (req, res, next) => {
  const { scenario, tamper } = (req.body ?? {}) as { scenario?: unknown; tamper?: unknown };
  if (!isScenario(scenario)) {
    res.status(400).json({ success: false, error: `scenario must be one of: ${Object.keys(SCENARIOS).join(', ')}` });
    return;
  }
  try {
    const results = await deliverEvents(buildScenario(scenario), tamper === true);
    recordAudit({
      actor: req.user!.email, role: req.user!.role, action: 'WEBHOOK_SIMULATE', outcome: 'ALLOWED',
      detail: `${scenario}${tamper ? ' (tampered)' : ''} → ${results.map((r) => r.httpStatus).join(',')}`,
    });
    res.json({ success: true, data: { results } });
  } catch (err) {
    next(err);
  }
});

demoRouter.post('/reset', requirePermission('demo:reset'), (req, res) => {
  resetDemo();
  recordAudit({ actor: req.user!.email, role: req.user!.role, action: 'DEMO_RESET', outcome: 'ALLOWED' });
  res.json({ success: true, data: { reset: true } });
});

demoRouter.get('/audit', requirePermission('audit:read'), (_req, res) => {
  res.json({ success: true, data: { entries: listAudit() } });
});
