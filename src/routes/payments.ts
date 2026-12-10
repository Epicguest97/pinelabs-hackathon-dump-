// routes/payments.ts
// REST endpoints for the three co-pilot workflows. Each route is guarded by an
// RBAC permission and delegates to payments/service.ts — the same functions the
// agent's tools call.

import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, requirePermission } from '../auth/middleware';
import { recordAudit } from '../auth/audit';
import * as svc from '../payments/service';

export const paymentsRouter = Router();
paymentsRouter.use(requireAuth);

type Handler = (req: Request, res: Response) => unknown;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = fn(req, res);
    if (!res.headersSent) res.json({ success: true, data });
  } catch (err) {
    if (err instanceof svc.ServiceError) {
      res.status(err.status).json({ success: false, error: err.message, code: err.code });
      return;
    }
    next(err);
  }
};

// ── Payment queries ──
paymentsRouter.get('/orders', requirePermission('payments:read'), wrap((req) => {
  const { status, method, q } = req.query as Record<string, string | undefined>;
  return { orders: svc.listOrders({ status, method, q }) };
}));

paymentsRouter.get('/orders/:orderId', requirePermission('payments:read'), wrap((req) => svc.getOrder(req.params.orderId)));

paymentsRouter.get('/summary', requirePermission('payments:read'), wrap((req) =>
  svc.summariseTransactions(Number(req.query.days ?? 7))
));

// ── Refunds / cancellations (admin) ──
paymentsRouter.post('/orders/:orderId/refunds', requirePermission('refunds:create'), wrap((req) => {
  const { amount, reason } = (req.body ?? {}) as { amount?: number; reason?: string };
  const result = svc.createRefund({ orderId: req.params.orderId, amount, reason, actor: req.user!.email });
  recordAudit({
    actor: req.user!.email, role: req.user!.role, action: 'REFUND_CREATE', outcome: 'ALLOWED',
    detail: `${result.refund.refundId} ${svc.rupees(result.refund.amount)} on ${req.params.orderId}`,
  });
  return result;
}));

paymentsRouter.post('/orders/:orderId/cancel', requirePermission('orders:cancel'), wrap((req) => {
  const order = svc.cancelOrder(req.params.orderId, req.user!.email);
  recordAudit({ actor: req.user!.email, role: req.user!.role, action: 'ORDER_CANCEL', outcome: 'ALLOWED', detail: order.orderId });
  return order;
}));

// ── Settlements ──
paymentsRouter.get('/settlements', requirePermission('settlements:read'), wrap((req) => {
  const { from, to } = req.query as Record<string, string | undefined>;
  return { settlements: svc.getSettlements(from, to) };
}));

paymentsRouter.get('/settlements/utr/:utr', requirePermission('settlements:read'), wrap((req) => svc.getSettlementByUTR(req.params.utr)));

paymentsRouter.get('/settlements/utr/:utr/analysis', requirePermission('settlements:analyze'), wrap((req) => svc.analyseSettlement(req.params.utr)));
