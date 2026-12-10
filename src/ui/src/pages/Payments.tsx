import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, rupees, when } from '../api';
import { Lock, PageHead, useApp } from '../App';
import type { Order } from '../types';

const STATUSES = ['', 'CAPTURED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'FAILED', 'PENDING', 'CANCELLED'];

export default function Payments() {
  const { attempt } = useApp();
  const [orders, setOrders] = useState<Order[]>([]);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [refunding, setRefunding] = useState<Order | null>(null);

  const load = useCallback(() => {
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (q) p.set('q', q);
    api<{ orders: Order[] }>(`/payments/orders?${p}`).then((d) => setOrders(d.orders)).catch(() => undefined);
  }, [status, q]);

  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);

  const cancel = async (o: Order) => {
    const r = await attempt(() => api(`/payments/orders/${o.orderId}/cancel`, { method: 'POST' }), `Cancelled ${o.orderId}`);
    if (r) load();
  };

  return (
    <>
      <PageHead title="Payments & refunds">
        The assistant’s <code>getOrder</code>, <code>createRefund</code> and <code>cancelOrder</code> tools, as buttons.
        Amounts are stored in paise, as in the Pine Labs API.
      </PageHead>

      <div className="toolbar">
        <label>Search<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order ID, invoice or customer" /></label>
        <label>Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {STATUSES.map((s) => <option key={s} value={s}>{s ? s.toLowerCase().replace('_', ' ') : 'any'}</option>)}
          </select>
        </label>
        <span className="muted">{orders.length} orders</span>
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Order</th><th>Customer</th><th>Method</th><th className="num">Amount</th><th>Status</th><th>Created</th><th><span className="sr">Actions</span></th></tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.orderId}>
                <td><code>{o.orderId}</code><div className="muted small">{o.merchantOrderReference}</div></td>
                <td>{o.customerId}</td>
                <td>{o.paymentMethod}</td>
                <td className="num">
                  {rupees(o.amount)}
                  {o.refundedAmount > 0 && <div className="muted small">−{rupees(o.refundedAmount)} refunded</div>}
                </td>
                <td><span className={`pill st-${o.status}`}>{o.status.toLowerCase().replace('_', ' ')}</span>{o.settlementHold && <div className="small warn-text">held from settlement</div>}</td>
                <td className="nowrap">{when(o.createdAt)}</td>
                <td className="actions">
                  {(o.status === 'CAPTURED' || o.status === 'PARTIALLY_REFUNDED') && <button className="btn ghost" onClick={() => setRefunding(o)}>Refund</button>}
                  {o.status === 'PENDING' && <button className="btn ghost" onClick={() => cancel(o)}>Cancel order</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {refunding && <RefundDialog order={refunding} onClose={(done) => { setRefunding(null); if (done) load(); }} />}
    </>
  );
}

function RefundDialog({ order, onClose }: { order: Order; onClose: (done: boolean) => void }) {
  const { attempt } = useApp();
  const max = order.amount - order.refundedAmount;
  const [amount, setAmount] = useState((max / 100).toFixed(2));
  const [reason, setReason] = useState('Customer request');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const paise = Math.round(parseFloat(amount) * 100);
    const r = await attempt(
      () => api(`/payments/orders/${order.orderId}/refunds`, { body: { amount: paise, reason } }),
      `Refunded ${rupees(paise)} on ${order.orderId}`
    );
    setBusy(false);
    onClose(Boolean(r));
  };

  return (
    <div className="scrim" onClick={() => onClose(false)}>
      <form className="dialog" role="dialog" aria-modal="true" aria-labelledby="rf-title" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <h2 id="rf-title">Refund {order.orderId}</h2>
        <p className="muted">The assistant asked “Reply YES to proceed” before this step. Here, the confirm button does that job.</p>
        <label>Amount in ₹ (up to {rupees(max)})
          <input type="number" step="0.01" min="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </label>
        <label>Reason<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} /></label>
        <div className="dialog-actions">
          <Lock perm="refunds:create" />
          <button type="button" className="btn ghost" onClick={() => onClose(false)}>Keep payment</button>
          <button className="btn" disabled={busy}>Confirm refund</button>
        </div>
      </form>
    </div>
  );
}
