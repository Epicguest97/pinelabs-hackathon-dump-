import { useEffect, useState } from 'react';
import { api, rupees } from '../api';
import { PageHead, useApp } from '../App';

interface Summary {
  totalOrders: number; successfulPayments: number; failedPayments: number; successRatePct: number;
  revenuePaise: number; refundedPaise: number; averageTicketPaise: number;
  byMethod: Record<string, { count: number; amount: number }>;
  byDay: Array<{ date: string; captured: number; failed: number; amount: number }>;
}

const MATRIX: Array<[string, string, boolean, boolean, boolean]> = [
  ['View payments, settlements, alerts', 'payments:read', true, true, true],
  ['Explain a settlement', 'settlements:analyze', false, true, true],
  ['Send test webhooks', 'webhooks:simulate', false, true, true],
  ['Acknowledge fraud alerts', 'alerts:ack', false, true, true],
  ['Issue refunds', 'refunds:create', false, false, true],
  ['Cancel orders', 'orders:cancel', false, false, true],
  ['Read the audit log', 'audit:read', false, false, true],
];

export default function Overview() {
  const { session } = useApp();
  const [s, setS] = useState<Summary | null>(null);

  useEffect(() => { api<Summary>('/payments/summary?days=14').then(setS).catch(() => undefined); }, []);

  const max = s ? Math.max(...s.byDay.map((d) => d.amount), 1) : 1;
  const role = session.user.role;

  return (
    <>
      <PageHead title="Last 14 days">
        Signed in as {session.user.name}. The figures come from the same summary function the assistant called as its
        <code>summariseTransactions</code> tool.
      </PageHead>

      {s && (
        <section className="figures" aria-label="Key figures">
          <div className="figure lead"><span>Collected</span><strong>{rupees(s.revenuePaise)}</strong></div>
          <div className="figure"><span>Success rate</span><strong>{s.successRatePct}%</strong><small>{s.failedPayments} failed of {s.totalOrders}</small></div>
          <div className="figure"><span>Average ticket</span><strong>{rupees(s.averageTicketPaise)}</strong></div>
          <div className="figure"><span>Refunded</span><strong>{rupees(s.refundedPaise)}</strong></div>
        </section>
      )}

      {s && (
        <section className="panel">
          <h2>Daily collections</h2>
          <div className="bars" role="img" aria-label="Bar chart of daily collected amount">
            {s.byDay.map((d) => (
              <div className="bar" key={d.date} title={`${d.date}: ${rupees(d.amount)} · ${d.captured} paid, ${d.failed} failed`}>
                <div className="bar-fill" style={{ height: `${(d.amount / max) * 100}%` }} />
                <span>{new Date(d.date).getUTCDate()}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="panel">
        <h2>Who can do what</h2>
        <p className="muted">
          Permissions are checked on the server for every request. The interface still lets you try actions your role
          can't perform, so you can see the 403 come back.
        </p>
        <table className="matrix">
          <thead>
            <tr><th>Action</th><th>Permission</th>{(['viewer', 'analyst', 'admin'] as const).map((r) => <th key={r} className={r === role ? 'me' : ''}>{r}</th>)}</tr>
          </thead>
          <tbody>
            {MATRIX.map(([label, perm, ...cells]) => (
              <tr key={perm}>
                <td>{label}</td>
                <td><code>{perm}</code></td>
                {cells.map((ok, i) => <td key={i} className={`${['viewer', 'analyst', 'admin'][i] === role ? 'me' : ''} ${ok ? 'yes' : 'no'}`}>{ok ? 'Yes' : 'No'}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="panel">
        <h2>Things to try</h2>
        <ol className="steps">
          <li>On <a href="#fraud">Webhooks & fraud</a>, send the “card testing” scenario and watch the alert arrive on its own.</li>
          <li>Tick “tamper with payload” and send again. The signature check rejects it with a 401.</li>
          <li>On <a href="#settlements">Settlements</a>, explain the short payout from five days ago.</li>
          <li>Sign in as the viewer and try a refund on <a href="#payments">Payments & refunds</a>.</li>
          <li>Open <a href="#notifications">Notifications</a> to see email deliveries fail and retry with backoff.</li>
        </ol>
      </section>
    </>
  );
}
