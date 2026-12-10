// In-browser backend for the static (GitHub Pages) build.
//
// The demo has no server: this module answers the same /api routes as the
// Express app by calling the backend's own modules directly. Payment logic, fraud
// rules, HMAC verification, the webhook handler, RBAC and the notification queue are
// the real files from src/, compiled for the browser. Only the thin HTTP layer
// (routing, auth guard) is re-expressed here.
//
// Every visitor gets an isolated copy of the data that resets on reload.

import './polyfills';
import crypto from 'crypto';
import { Buffer } from 'buffer';

import * as svc from '../../../payments/service';
import { findUserByEmail, findUserById, verifyPassword, toPublic, listDemoAccounts, type PublicUser } from '../../../auth/users';
import { hasPermission, permissionsFor, type Permission } from '../../../auth/rbac';
import { recordAudit, listAudit } from '../../../auth/audit';
import { getAlerts, acknowledgeAlert, unacknowledgedAlertCount } from '../../../db/store';
import { listNotifications, listDeliveries, notificationBus } from '../../../notifications/queue';
import { webhookHandler } from '../../../webhook/handler';
import { buildScenario, isScenario, sign, SCENARIOS } from '../../../demo/simulator';
import { resetDemo } from '../../../demo/seed';
import { config } from '../../../config';
import type { PinePaymentData } from '../../../shared/types';

resetDemo();

// ─── Tiny HTTP-ish plumbing ───────────────────────────────────────────────────

export interface Reply { status: number; body: unknown }

class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

const ok = (data: unknown): Reply => ({ status: 200, body: { success: true, data } });

// Signed session token: "<userId>.<hmac>". Not a security boundary here (the code runs on the
// visitor's machine) but it keeps the same login → token → guard flow as the server.
const TOKEN_KEY = 'static-demo-session-key';
const tokenFor = (id: string) => `${id}.${crypto.createHmac('sha256', TOKEN_KEY).update(id).digest('hex')}`;

function userFromToken(token: string | null): PublicUser | null {
  const id = token?.split('.')[0] ?? '';
  if (!token || tokenFor(id) !== token) return null;
  const u = findUserById(id);
  return u ? toPublic(u) : null;
}

function guard(user: PublicUser | null, perm: Permission | null, method: string, path: string): PublicUser {
  if (!user) throw new HttpError(401, 'Authentication required', 'UNAUTHENTICATED');
  if (perm && !hasPermission(user.role, perm)) {
    recordAudit({ actor: user.email, role: user.role, action: `${method} /api${path}`, outcome: 'DENIED', detail: `missing permission ${perm}` });
    throw new HttpError(403, `Forbidden: your role (${user.role}) lacks "${perm}"`, 'FORBIDDEN');
  }
  return user;
}

// ─── Webhook delivery through the real handler ───────────────────────────────

async function postWebhook(raw: string, signature: string): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code: number) { this.statusCode = code; return this; },
      json(body: unknown) { resolve({ status: this.statusCode, body }); return this; },
    };
    const req = { body: Buffer.from(raw), headers: { 'x-pine-signature': signature } };
    // webhookHandler is the Express handler from src/webhook/handler.ts.
    void (webhookHandler as unknown as (q: unknown, r: unknown) => Promise<void>)(req, res);
  });
}

async function simulate(scenario: string, tamper: boolean) {
  if (!isScenario(scenario)) throw new HttpError(400, `scenario must be one of: ${Object.keys(SCENARIOS).join(', ')}`);
  const results = [];
  for (const event of buildScenario(scenario)) {
    const data = event.data as PinePaymentData;
    const body = JSON.stringify(event);
    const signature = sign(body);
    const sent = tamper ? body.replace(`"amount":${data.amount}`, `"amount":${data.amount * 10}`) : body;
    const r = await postWebhook(sent, signature);
    results.push({ eventId: event.event_id, eventType: event.event_type, orderId: data.order_id, amount: data.amount, signature, tampered: tamper, httpStatus: r.status, response: r.body });
  }
  return results;
}

// ─── Routes ───────────────────────────────────────────────────────────────────

async function route(method: string, path: string, body: Record<string, unknown>, token: string | null): Promise<unknown> {
  const url = new URL(path, 'http://x');
  const p = url.pathname;
  const q = Object.fromEntries(url.searchParams);
  const user = userFromToken(token);
  const need = (perm: Permission | null) => guard(user, perm, method, path);
  let m: RegExpMatchArray | null;

  // Public
  if (method === 'GET' && p === '/demo/status') {
    return { bedrock: 'offline', pineLabs: 'simulated', fraudScoring: 'rule-engine', outboundWebhook: 'simulated', runtime: 'browser' };
  }
  if (method === 'GET' && p === '/auth/demo-accounts') return { accounts: listDemoAccounts(), password: config.demoPassword };
  if (method === 'POST' && p === '/auth/login') {
    const u = typeof body.email === 'string' ? findUserByEmail(body.email) : undefined;
    if (!u || !verifyPassword(String(body.password ?? ''), u.passwordHash)) throw new HttpError(401, 'Invalid email or password');
    recordAudit({ actor: u.email, role: u.role, action: 'LOGIN', outcome: 'ALLOWED' });
    return { token: tokenFor(u.id), user: toPublic(u), permissions: permissionsFor(u.role) };
  }

  // Authenticated
  if (method === 'GET' && p === '/auth/me') { const u = need(null); return { user: u, permissions: permissionsFor(u.role) }; }

  if (method === 'GET' && p === '/payments/orders') { need('payments:read'); return { orders: svc.listOrders({ status: q.status, method: q.method, q: q.q }) }; }
  if (method === 'GET' && p === '/payments/summary') { need('payments:read'); return svc.summariseTransactions(Number(q.days ?? 7)); }
  if (method === 'GET' && (m = p.match(/^\/payments\/orders\/([^/]+)$/))) { need('payments:read'); return svc.getOrder(decodeURIComponent(m[1])); }
  if (method === 'POST' && (m = p.match(/^\/payments\/orders\/([^/]+)\/refunds$/))) {
    const u = need('refunds:create');
    const r = svc.createRefund({ orderId: decodeURIComponent(m[1]), amount: body.amount as number | undefined, reason: body.reason as string | undefined, actor: u.email });
    recordAudit({ actor: u.email, role: u.role, action: 'REFUND_CREATE', outcome: 'ALLOWED', detail: `${r.refund.refundId} ${svc.rupees(r.refund.amount)} on ${r.order.orderId}` });
    return r;
  }
  if (method === 'POST' && (m = p.match(/^\/payments\/orders\/([^/]+)\/cancel$/))) {
    const u = need('orders:cancel');
    const o = svc.cancelOrder(decodeURIComponent(m[1]), u.email);
    recordAudit({ actor: u.email, role: u.role, action: 'ORDER_CANCEL', outcome: 'ALLOWED', detail: o.orderId });
    return o;
  }
  if (method === 'GET' && p === '/payments/settlements') { need('settlements:read'); return { settlements: svc.getSettlements(q.from, q.to) }; }
  if (method === 'GET' && (m = p.match(/^\/payments\/settlements\/utr\/([^/]+)\/analysis$/))) { need('settlements:analyze'); return svc.analyseSettlement(decodeURIComponent(m[1])); }
  if (method === 'GET' && (m = p.match(/^\/payments\/settlements\/utr\/([^/]+)$/))) { need('settlements:read'); return svc.getSettlementByUTR(decodeURIComponent(m[1])); }

  if (method === 'GET' && p === '/alerts') {
    const u = need('alerts:read');
    return { alerts: await getAlerts(u.merchantId, q.unread === 'true'), unreadCount: await unacknowledgedAlertCount(u.merchantId) };
  }
  if (method === 'POST' && (m = p.match(/^\/alerts\/([^/]+)\/ack$/))) {
    const u = need('alerts:ack');
    if (!(await acknowledgeAlert(m[1], u.email))) throw new HttpError(404, 'Alert not found');
    recordAudit({ actor: u.email, role: u.role, action: 'ALERT_ACK', outcome: 'ALLOWED', detail: m[1] });
    return { acknowledged: true };
  }

  if (method === 'GET' && p === '/notifications') { need('notifications:read'); return { notifications: listNotifications() }; }
  if (method === 'GET' && p === '/notifications/deliveries') { need('notifications:read'); return { deliveries: listDeliveries() }; }

  if (method === 'GET' && p === '/demo/scenarios') { need(null); return { scenarios: SCENARIOS }; }
  if (method === 'POST' && p === '/demo/webhook') {
    const u = need('webhooks:simulate');
    const results = await simulate(String(body.scenario), body.tamper === true);
    recordAudit({ actor: u.email, role: u.role, action: 'WEBHOOK_SIMULATE', outcome: 'ALLOWED', detail: `${body.scenario}${body.tamper ? ' (tampered)' : ''} → ${results.map((r) => r.httpStatus).join(',')}` });
    return { results };
  }
  if (method === 'POST' && p === '/demo/reset') { need('demo:reset'); resetDemo(); return { reset: true }; }
  if (method === 'GET' && p === '/demo/audit') { need('audit:read'); return { entries: listAudit() }; }

  if (method === 'POST' && p === '/chat') {
    need(null);
    throw new HttpError(503, 'The AI assistant ran on AWS Bedrock credits provided for the hackathon, which have since expired. Every workflow it orchestrated (payment queries, refunds, settlement analysis) is available from the dashboard.', 'AGENT_OFFLINE');
  }

  throw new HttpError(404, 'Not found');
}

export async function handle(method: string, path: string, body: unknown, token: string | null): Promise<Reply> {
  try {
    return ok(await route(method, path, (body ?? {}) as Record<string, unknown>, token));
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, body: { success: false, error: err.message, code: err.code } };
    if (err instanceof svc.ServiceError) return { status: err.status, body: { success: false, error: err.message, code: err.code } };
    console.error(err);
    return { status: 500, body: { success: false, error: 'Internal error' } };
  }
}

/** Same events the server streams over SSE, delivered straight from the in-browser event bus. */
export function subscribe(handlers: { notification: (n: unknown) => void; delivery: (d: unknown) => void; alert: (a: unknown) => void }): () => void {
  notificationBus.on('notification', handlers.notification);
  notificationBus.on('delivery', handlers.delivery);
  notificationBus.on('alert', handlers.alert);
  return () => {
    notificationBus.off('notification', handlers.notification);
    notificationBus.off('delivery', handlers.delivery);
    notificationBus.off('alert', handlers.alert);
  };
}
