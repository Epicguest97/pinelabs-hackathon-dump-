import { useEffect, useMemo, useState } from 'react';
import { api, ago } from '../api';
import { PageHead, useApp } from '../App';
import type { Delivery, Notification } from '../types';

const CHANNEL: Record<Delivery['channel'], string> = { in_app: 'In-app', email: 'Email', webhook: 'Webhook' };

export default function Notifications() {
  const { live } = useApp();
  const [initial, setInitial] = useState<{ n: Notification[]; d: Delivery[] }>({ n: [], d: [] });
  const [, tick] = useState(0);

  useEffect(() => {
    Promise.all([
      api<{ notifications: Notification[] }>('/notifications'),
      api<{ deliveries: Delivery[] }>('/notifications/deliveries'),
    ]).then(([a, b]) => setInitial({ n: a.notifications, d: b.deliveries })).catch(() => undefined);
    const t = setInterval(() => tick((x) => x + 1), 5000); // refresh relative times
    return () => clearInterval(t);
  }, []);

  const notifications = useMemo(() => {
    const seen = new Set<string>();
    return [...live.notifications, ...initial.n].filter((n) => !seen.has(n.id) && seen.add(n.id));
  }, [live.notifications, initial.n]);

  const deliveries = useMemo(() => {
    const map: Record<string, Delivery> = {};
    for (const d of initial.d) map[d.id] = d;
    Object.assign(map, live.deliveries);
    return Object.values(map).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60);
  }, [initial.d, live.deliveries]);

  const titleOf = (id: string) => notifications.find((n) => n.id === id)?.title ?? '';
  const retried = deliveries.filter((d) => d.attempts > 1).length;

  return (
    <>
      <PageHead title="Notifications">
        Nothing here is sent inside the request that caused it. Events go onto a queue, and a background worker
        delivers each one to every channel it should reach, retrying failures with exponential backoff. Updates
        stream to this page over Server-Sent Events.
      </PageHead>

      <div className="split">
        <section className="panel">
          <h2>Live feed {live.connected && <span className="dot on" aria-label="connected" />}</h2>
          {notifications.length === 0 && <p className="muted">Quiet so far. Send an event from Webhooks & fraud or issue a refund, then come back.</p>}
          <ul className="feed">
            {notifications.map((n) => (
              <li key={n.id} className={`sev-${n.severity}`}>
                <strong>{n.title}</strong>
                <span>{n.body}</span>
                <small className="muted">{n.type} · {ago(n.createdAt)}</small>
              </li>
            ))}
          </ul>
        </section>

        <section className="panel">
          <h2>Delivery log</h2>
          <p className="muted small">
            The simulated email provider fails about a third of first attempts, so you can watch retries happen.
            {retried > 0 && ` ${retried} of these needed more than one attempt.`}
          </p>
          <div className="table-wrap">
            <table className="data compact">
              <thead><tr><th>Channel</th><th>Notification</th><th>State</th><th className="num">Attempts</th><th className="num">Took</th></tr></thead>
              <tbody>
                {deliveries.map((d) => (
                  <tr key={d.id}>
                    <td>{CHANNEL[d.channel]}</td>
                    <td>{titleOf(d.notificationId) || d.type}{d.lastError && <div className="small error-text">{d.lastError}</div>}</td>
                    <td><span className={`pill dl-${d.status}`}>{d.status}</span></td>
                    <td className="num">{d.attempts}/{d.maxAttempts}</td>
                    <td className="num">{d.latencyMs != null ? `${d.latencyMs} ms` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </>
  );
}
