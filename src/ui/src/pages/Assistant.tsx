import { useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { PageHead } from '../App';

const TOOLS: Array<[string, string, string, string]> = [
  ['getOrder', 'Look up an order by its Pine Labs order ID', 'Payments & refunds', 'payments:read'],
  ['createOrder', 'Create a payment order for a customer', 'Pine Labs toolkit', 'orders:cancel'],
  ['cancelOrder', 'Cancel a pending order, after the merchant confirms', 'Payments & refunds', 'orders:cancel'],
  ['createRefund', 'Refund a captured payment, after the merchant confirms', 'Payments & refunds', 'refunds:create'],
  ['summariseTransactions', 'Revenue, success rate and breakdown for the last N days', 'Overview', 'payments:read'],
  ['getSettlements', 'Settlement reports for a date range', 'Settlements', 'settlements:read'],
  ['getSettlementByUTR', 'Find the settlement behind a bank UTR and explain it', 'Settlements', 'settlements:read'],
];

const EXAMPLES = [
  'Why was my payout on the 5th lower than usual?',
  'Refund ₹500 on order v1-2512051130-aa-Q7K2PX',
  'How did UPI perform this week compared with cards?',
];

export default function Assistant() {
  const [message, setMessage] = useState(EXAMPLES[0]);
  const [reply, setReply] = useState<string | null>(null);

  const send = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api<{ reply: string }>('/chat', { body: { message } });
      setReply(r.reply);
    } catch (err) {
      setReply(`${(err as ApiError).status} · ${(err as ApiError).message}`);
    }
  };

  return (
    <>
      <PageHead title="AI assistant">
        Merchants typed questions like the ones below. A LangChain agent on AWS Bedrock (Claude 3.5 Sonnet) picked which
        tools to call, kept the conversation per session, and asked for an explicit “YES” before moving money.
      </PageHead>

      <section className="panel offline">
        <h2>Offline: the Bedrock credits came from the hackathon</h2>
        <p>
          The agent code is unchanged in <code>src/agent/</code>. Setting AWS credentials brings it back. Every tool it
          called is wired to a page in this demo, so you can run the same workflows by hand.
        </p>
        <form className="chat-try" onSubmit={send}>
          <label className="sr" htmlFor="msg">Message</label>
          <input id="msg" value={message} onChange={(e) => setMessage(e.target.value)} />
          <button className="btn ghost">Send to /api/chat</button>
        </form>
        <div className="examples">
          {EXAMPLES.map((x) => <button key={x} className="chip" onClick={() => setMessage(x)}>{x}</button>)}
        </div>
        {reply && <p className="reply" role="status">{reply}</p>}
      </section>

      <section className="panel">
        <h2>Tools the agent could call</h2>
        <p className="muted">
          Tools that move money are only handed to the model when the signed-in user’s role allows them, so a read-only user
          can’t talk the model into a refund.
        </p>
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Tool</th><th>What it does</th><th>Try it on</th><th>Permission</th></tr></thead>
            <tbody>
              {TOOLS.map(([name, what, where, perm]) => (
                <tr key={name}><td><code>{name}</code></td><td>{what}</td><td>{where}</td><td><code>{perm}</code></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
