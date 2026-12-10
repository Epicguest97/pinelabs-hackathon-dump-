// routes/notifications.ts
// GET /api/notifications          — recent notifications
// GET /api/notifications/deliveries — per-channel delivery jobs (status, attempts, errors)
// GET /api/notifications/stream?token=… — Server-Sent Events live feed
//   (EventSource can't send headers, so the JWT is passed as a query param)

import { Router } from 'express';
import { requireAuth, requirePermission, userFromToken } from '../auth/middleware';
import { hasPermission } from '../auth/rbac';
import { listNotifications, listDeliveries, notificationBus } from '../notifications/queue';

export const notificationsRouter = Router();

notificationsRouter.get('/stream', (req, res) => {
  const user = userFromToken(String(req.query.token ?? ''));
  if (!user || !hasPermission(user.role, 'notifications:read')) {
    res.status(401).end();
    return;
  }

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();

  const send = (event: string) => (payload: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
  const onNotification = send('notification');
  const onDelivery = send('delivery');
  const onAlert = send('alert');
  notificationBus.on('notification', onNotification);
  notificationBus.on('delivery', onDelivery);
  notificationBus.on('alert', onAlert);
  res.write(`event: ready\ndata: ${JSON.stringify({ user: user.email })}\n\n`);

  const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => {
    clearInterval(heartbeat);
    notificationBus.off('notification', onNotification);
    notificationBus.off('delivery', onDelivery);
    notificationBus.off('alert', onAlert);
  });
});

notificationsRouter.use(requireAuth, requirePermission('notifications:read'));

notificationsRouter.get('/', (_req, res) => {
  res.json({ success: true, data: { notifications: listNotifications() } });
});

notificationsRouter.get('/deliveries', (_req, res) => {
  res.json({ success: true, data: { deliveries: listDeliveries() } });
});
