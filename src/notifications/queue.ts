// notifications/queue.ts
// Asynchronous notification pipeline.
//
// Producers (webhook handler, refund service, …) call enqueueNotification() and
// return immediately. Each notification is fanned out into one delivery job per
// channel; a background worker processes jobs with exponential-backoff retries.
//
// Channels
//   in_app   → pushed to connected dashboards over Server-Sent Events
//   email    → simulated provider (logs + random transient failures to exercise retries)
//   webhook  → HMAC-signed POST to NOTIFY_WEBHOOK_URL if configured, otherwise simulated
//
// Swap the in-memory job list for SQS / BullMQ in production; the producer API stays the same.

import crypto from 'crypto';
import { EventEmitter } from 'events';
import { config } from '../config';

export type NotificationType =
  | 'fraud.alert'
  | 'payment.captured'
  | 'payment.failed'
  | 'refund.processed'
  | 'order.cancelled';

export type Channel = 'in_app' | 'email' | 'webhook';
export type Severity = 'info' | 'warning' | 'critical';

export interface NotificationPayload {
  title: string;
  body: string;
  severity: Severity;
  data?: Record<string, unknown>;
}

export interface Notification extends NotificationPayload {
  id: string;
  type: NotificationType;
  createdAt: string;
}

export interface DeliveryJob {
  id: string;
  notificationId: string;
  type: NotificationType;
  channel: Channel;
  status: 'queued' | 'retrying' | 'delivered' | 'failed';
  attempts: number;
  maxAttempts: number;
  nextAttemptAt: number;
  lastError?: string;
  createdAt: string;
  deliveredAt?: string;
  latencyMs?: number;
}

/** Live event bus — the SSE route subscribes to this. */
export const notificationBus = new EventEmitter();
notificationBus.setMaxListeners(200);

const notifications: Notification[] = [];
const jobs: DeliveryJob[] = [];
const MAX_KEEP = 300;
const BASE_BACKOFF_MS = 400;

/** Routing rules: which channels a notification goes to. */
function channelsFor(type: NotificationType, severity: Severity): Channel[] {
  if (type === 'fraud.alert') return severity === 'critical' ? ['in_app', 'email', 'webhook'] : ['in_app', 'email'];
  if (type === 'refund.processed') return ['in_app', 'email'];
  return ['in_app'];
}

export function enqueueNotification(type: NotificationType, payload: NotificationPayload): Notification {
  const n: Notification = { id: crypto.randomUUID(), type, createdAt: new Date().toISOString(), ...payload };
  notifications.unshift(n);
  if (notifications.length > MAX_KEEP) notifications.length = MAX_KEEP;

  for (const channel of channelsFor(type, payload.severity)) {
    const job: DeliveryJob = {
      id: crypto.randomUUID(),
      notificationId: n.id,
      type,
      channel,
      status: 'queued',
      attempts: 0,
      maxAttempts: 4,
      nextAttemptAt: Date.now(),
      createdAt: n.createdAt,
    };
    jobs.unshift(job);
    notificationBus.emit('delivery', job);
  }
  if (jobs.length > MAX_KEEP) jobs.length = MAX_KEEP;
  scheduleTick();
  return n;
}

// ─── Channel adapters ─────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function deliver(job: DeliveryJob, n: Notification): Promise<void> {
  switch (job.channel) {
    case 'in_app':
      notificationBus.emit('notification', n);
      return;

    case 'email': {
      await sleep(150 + Math.random() * 400); // provider latency
      // ~35% transient failure on first attempt so the retry path is visible in the demo.
      if (job.attempts === 1 && Math.random() < 0.35) throw new Error('SMTP 421: service temporarily unavailable');
      console.log(`[notify:email] to=merchant-ops@demo.dev subject="${n.title}"`);
      return;
    }

    case 'webhook': {
      const body = JSON.stringify({ id: n.id, type: n.type, createdAt: n.createdAt, title: n.title, body: n.body, data: n.data });
      const signature = crypto.createHmac('sha256', config.webhookSecret).update(body).digest('hex');
      if (!config.notifyWebhookUrl) {
        await sleep(100 + Math.random() * 300);
        console.log(`[notify:webhook] (simulated) X-Copilot-Signature=${signature.slice(0, 16)}…`);
        return;
      }
      const res = await fetch(config.notifyWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Copilot-Signature': signature },
        body,
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) throw new Error(`Webhook responded ${res.status}`);
      return;
    }
  }
}

// ─── Worker ───────────────────────────────────────────────────────────────────

let ticking = false;
let timer: NodeJS.Timeout | null = null;

function scheduleTick(delay = 0): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void tick(), delay);
}

async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    const now = Date.now();
    const due = jobs.filter((j) => (j.status === 'queued' || j.status === 'retrying') && j.nextAttemptAt <= now);
    await Promise.all(due.map(runJob));
  } finally {
    ticking = false;
  }
  const pending = jobs.filter((j) => j.status === 'queued' || j.status === 'retrying');
  if (pending.length) {
    const next = Math.min(...pending.map((j) => j.nextAttemptAt));
    scheduleTick(Math.max(50, next - Date.now()));
  }
}

async function runJob(job: DeliveryJob): Promise<void> {
  const n = notifications.find((x) => x.id === job.notificationId);
  if (!n) {
    job.status = 'failed';
    job.lastError = 'notification expired';
    return;
  }
  job.attempts++;
  const started = Date.now();
  try {
    await deliver(job, n);
    job.status = 'delivered';
    job.deliveredAt = new Date().toISOString();
    job.latencyMs = Date.now() - new Date(job.createdAt).getTime();
    job.lastError = undefined;
  } catch (err) {
    job.lastError = (err as Error).message;
    if (job.attempts >= job.maxAttempts) {
      job.status = 'failed';
    } else {
      job.status = 'retrying';
      job.nextAttemptAt = started + BASE_BACKOFF_MS * 2 ** job.attempts; // 800ms, 1.6s, 3.2s …
    }
  }
  notificationBus.emit('delivery', job);
}

// ─── Queries ──────────────────────────────────────────────────────────────────

export function listNotifications(limit = 50): Notification[] {
  return notifications.slice(0, limit);
}

export function listDeliveries(limit = 100): DeliveryJob[] {
  return jobs.slice(0, limit);
}

export function clearNotifications(): void {
  notifications.length = 0;
  jobs.length = 0;
}
