import { useEffect, useState, type FormEvent } from 'react';
import { api, rupees } from '../api';
import { Lock, PageHead, useApp } from '../App';
import type { Analysis, Settlement } from '../types';

export default function Settlements() {
  const { attempt } = useApp();
  const [rows, setRows] = useState<Settlement[]>([]);
  const [utr, setUtr] = useState('');
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [found, setFound] = useState<Settlement | null>(null);

  useEffect(() => { api<{ settlements: Settlement[] }>('/payments/settlements').then((d) => setRows(d.settlements)).catch(() => undefined); }, []);

  const explain = async (u: string) => {
    const a = await attempt(() => api<Analysis>(`/payments/settlements/utr/${encodeURIComponent(u)}/analysis`));
    if (a) setAnalysis(a);
  };

  const lookup = async (e: FormEvent) => {
    e.preventDefault();
    const s = await attempt(() => api<Settlement>(`/payments/settlements/utr/${encodeURIComponent(utr.trim())}`));
    setFound(s ?? null);
  };

  return (
    <>
      <PageHead title="Settlements">
        Each day’s card and UPI collections reach the bank the next day, minus fees and refunds. If a payout looks
        short, “Explain” compares it with the day’s orders, the way the assistant did with <code>getSettlementByUTR</code>.
      </PageHead>

      <form className="toolbar" onSubmit={lookup}>
        <label>Find by bank reference (UTR)<input value={utr} onChange={(e) => setUtr(e.target.value)} placeholder={rows[0]?.utr ?? 'HDFC…'} /></label>
        <button className="btn ghost">Look up</button>
        {found && <span>Credited <strong>{rupees(found.amount)}</strong> on {found.settlementDate} for {found.ordersIncluded} orders. <button type="button" className="link" onClick={() => explain(found.utr)}>Explain</button></span>}
      </form>

      {analysis && (
        <section className={`panel analysis ${analysis.hasDiscrepancy ? 'short' : 'even'}`} aria-live="polite">
          <div className="analysis-head">
            <h2>{analysis.hasDiscrepancy ? `${rupees(analysis.shortfallPaise)} short` : 'Payout matches'} · UTR {analysis.settlement.utr}</h2>
            <button className="link" onClick={() => setAnalysis(null)}>Close</button>
          </div>
          <div className="recon">
            <div><span>Expected net</span><strong>{rupees(analysis.expected.netPaise)}</strong></div>
            <div><span>Received</span><strong>{rupees(analysis.settlement.amount)}</strong></div>
            <div><span>Difference</span><strong>{rupees(analysis.shortfallPaise)}</strong></div>
          </div>
          <ul className="findings">{analysis.findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </section>
      )}

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Credited</th><th>For orders on</th><th>UTR</th><th className="num">Orders</th><th className="num">Gross</th><th className="num">Fees</th><th className="num">Refunds</th><th className="num">Net</th><th><span className="sr">Actions</span></th></tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.utr}>
                <td className="nowrap">{s.settlementDate}</td>
                <td className="nowrap">{s.businessDate}</td>
                <td><code>{s.utr}</code></td>
                <td className="num">{s.ordersIncluded}</td>
                <td className="num">{rupees(s.grossAmount)}</td>
                <td className="num muted">−{rupees(s.feeAmount)}</td>
                <td className="num muted">{s.refundDeductions ? `−${rupees(s.refundDeductions)}` : '—'}</td>
                <td className="num"><strong>{rupees(s.amount)}</strong></td>
                <td className="actions"><button className="btn ghost" onClick={() => explain(s.utr)}>Explain</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Explaining a settlement needs analyst access or higher. <Lock perm="settlements:analyze" /></p>
    </>
  );
}
