import { useCallback, useEffect, useState } from 'react';
import { api, rupees, ago } from '../api';
import { Lock, PageHead, useApp } from '../App';
import type { FraudAlert } from '../types';

interface Result {
  eventId: string; eventType: string; orderId: string; amount: number; signature: string;
  tampered: boolean; httpStatus: number;
}

type StageState = 'idle' | 'done' | 'fail' | 'wait';

export default function Fraud() {
  const { attempt, can, live, status } = useApp();
  const [scenarios, setScenarios] = useState<Record<string, string>>({});
  const [scenario, setScenario] = useState('card_testing');
  const [tamper, setTamper] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<Result[] | null>(null);
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [settled, setSettled] = useState(false);

  const loadAlerts = useCallback(() => api<{ alerts: FraudAlert[] }>('/alerts').then((d) => setAlerts(d.alerts)).catch(() => undefined), []);

  useEffect(() => { api<{ scenarios: Record<string, string> }>('/demo/scenarios').then((d) => setScenarios(d.scenarios)).catch(() => undefined); }, []);
  useEffect(() => { loadAlerts(); }, [loadAlerts, live.alertTick]);

  const send = async () => {
    setBusy(true);
    setResults(null);
    setSettled(false);
    const r = await attempt(() => api<{ results: Result[] }>('/demo/webhook', { body: { scenario, tamper } }));
    setBusy(false);
    if (!r) return;
    setResults(r.results);
    // Scoring runs after the webhook has already returned 200; give it a moment, then read the outcome.
    setTimeout(() => { loadAlerts().then(() => setSettled(true)); }, 900);
  };

  const ack = async (a: FraudAlert) => {
    const ok = await attempt(() => api(`/alerts/${a.id}/ack`, { method: 'POST' }), 'Alert acknowledged');
    if (ok) loadAlerts();
  };

  const last = results?.[results.length - 1];
  const lastAlert = last ? alerts.find((a) => a.orderId === last.orderId) : undefined;
  const accepted = last ? last.httpStatus === 200 : false;

  const stages: Array<{ name: string; state: StageState; detail: string }> = last
    ? [
        { name: 'Sign', state: 'done', detail: `HMAC-SHA256 ${last.signature.slice(0, 12)}…` },
        { name: 'Verify', state: accepted ? 'done' : 'fail', detail: accepted ? '200 · signature matches the raw body' : `${last.httpStatus} · body changed after signing` },
        { name: 'Store', state: accepted ? 'done' : 'idle', detail: accepted ? 'Payment saved to history' : 'Skipped' },
        {
          name: 'Score',
          state: !accepted ? 'idle' : settled ? 'done' : 'wait',
          detail: !accepted ? 'Skipped' : !settled ? 'Scoring…' : lastAlert ? `${lastAlert.risk} · ${lastAlert.flags.join(', ')}` : 'LOW · no anomalies',
        },
        {
          name: 'Notify',
          state: !accepted ? 'idle' : settled ? 'done' : 'wait',
          detail: !accepted ? 'Skipped' : !settled ? 'Queued' : lastAlert ? (lastAlert.risk === 'HIGH' ? 'In-app, email, signed webhook' : 'In-app, email') : 'In-app only',
        },
      ]
    : ['Sign', 'Verify', 'Store', 'Score', 'Notify'].map((name) => ({ name, state: 'idle' as const, detail: '' }));

  return (
    <>
      <PageHead title="Webhooks & fraud">
        Pine Labs posts payment events to <code>/webhook/pinelabs</code>, signed with a shared secret. This sends real
        signed requests to that endpoint. The server checks the signature against the raw body before parsing it,
        replies 200 straight away, then scores the payment in the background
        {status ? ` using the ${status.fraudScoring === 'rule-engine' ? 'rule engine (Bedrock is offline)' : 'Bedrock LLM'}` : ''}.
      </PageHead>

      <section className="panel sim">
        <fieldset className="scenarios">
          <legend>Event to send</legend>
          {Object.entries(scenarios).map(([id, label]) => (
            <label key={id} className={`scenario ${scenario === id ? 'on' : ''}`}>
              <input type="radio" name="scenario" value={id} checked={scenario === id} onChange={() => setScenario(id)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <div className="sim-actions">
          <label className="check"><input type="checkbox" checked={tamper} onChange={(e) => setTamper(e.target.checked)} />Tamper with payload (multiply the amount by 10 after signing)</label>
          <button className="btn" onClick={send} disabled={busy}>{busy ? 'Sending…' : 'Send signed event'}</button>
          {!can('webhooks:simulate') && <Lock perm="webhooks:simulate" />}
        </div>

        <ol className={`pipeline ${last ? 'run' : ''}`} key={last?.eventId ?? 'idle'} aria-label="Processing stages for the last event">
          {stages.map((s, i) => (
            <li key={s.name} className={`stage ${s.state}`} style={{ animationDelay: `${i * 140}ms` }}>
              <span className="stage-n">{i + 1}</span>
              <strong>{s.name}</strong>
              <span className="stage-d">{s.detail}</span>
            </li>
          ))}
        </ol>

        {results && results.length > 1 && (
          <table className="data compact">
            <thead><tr><th>Event</th><th>Order</th><th className="num">Amount</th><th>Response</th></tr></thead>
            <tbody>
              {results.map((r) => (
                <tr key={r.eventId}><td>{r.eventType}</td><td><code>{r.orderId}</code></td><td className="num">{rupees(r.amount)}</td><td>{r.httpStatus}</td></tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="panel">
        <h2>Fraud alerts <span className="muted">({alerts.filter((a) => !a.acknowledged).length} open)</span></h2>
        {alerts.length === 0 && <p className="muted">No alerts yet. Send the amount spike or card testing event above to raise one.</p>}
        <ul className="alerts">
          {alerts.map((a) => (
            <li key={a.id} className={`alert risk-${a.risk} ${a.acknowledged ? 'acked' : ''}`}>
              <div className="alert-risk">{a.risk}</div>
              <div className="alert-body">
                <strong>{rupees(a.amount)}</strong> <code>{a.orderId}</code>
                <p>{a.reason}</p>
                <div className="flags">{a.flags.map((f) => <span key={f}>{f.replace(/_/g, ' ')}</span>)}</div>
              </div>
              <div className="alert-side">
                <span className="muted small">{ago(a.createdAt)} · {a.scoredBy}</span>
                {a.acknowledged
                  ? <span className="small muted">Acknowledged by {a.acknowledgedBy}</span>
                  : <button className="btn ghost" onClick={() => ack(a)}>Acknowledge</button>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
