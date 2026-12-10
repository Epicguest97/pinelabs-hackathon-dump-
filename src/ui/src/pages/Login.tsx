import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import type { Role, Session, Status } from '../types';

interface Account { email: string; name: string; role: Role }

const ROLE_COPY: Record<Role, string> = {
  admin: 'Issue refunds, cancel orders, read the audit log, reset demo data.',
  analyst: 'Analyse settlements, simulate webhooks, acknowledge fraud alerts.',
  viewer: 'Read-only. Try a refund to watch the server refuse it.',
};

export default function Login({ onLogin, status }: { onLogin: (token: string, s: Session) => void; status: Status | null }) {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [password, setPassword] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ accounts: Account[]; password: string }>('/auth/demo-accounts')
      .then((d) => { setAccounts(d.accounts); setPassword(d.password); })
      .catch(() => setError('The API is not reachable. Start the server with npm run dev.'));
  }, []);

  const login = async (e: string, p: string) => {
    setBusy(true);
    setError('');
    try {
      const d = await api<{ token: string } & Session>('/auth/login', { body: { email: e, password: p } });
      onLogin(d.token, { user: d.user, permissions: d.permissions });
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const submit = (e: FormEvent) => { e.preventDefault(); void login(email, password); };

  return (
    <div className="login">
      <section className="login-intro">
        <span className="brand-mark big" aria-hidden>₹</span>
        <h1>Merchant Co-pilot</h1>
        <p className="lede">
          A payment assistant for merchants, built at the Pine Labs hackathon. Merchants asked questions in plain
          language and an LLM called payment tools to answer them: look up orders, issue refunds, explain short settlements.
        </p>
        <p>
          The AI chat ran on AWS Bedrock credits provided for the event and is offline now. Everything the
          assistant could do runs here against a simulated Pine Labs account, with the original
          webhook verification, fraud scoring, access control and notification pipeline.
        </p>
        {status?.runtime === 'browser' && (
          <p>
            This copy has no server. The backend code from the repository (payment logic, signature checks, fraud rules,
            access control, notification queue) is compiled into the page and runs locally. Your data is private to this
            tab and resets when you reload.
          </p>
        )}
        {status && (
          <dl className="status-list">
            <div><dt>AI chat (Bedrock)</dt><dd className={status.bedrock === 'live' ? 'ok' : 'off'}>{status.bedrock}</dd></div>
            <div><dt>Pine Labs API</dt><dd className={status.pineLabs === 'live' ? 'ok' : 'sim'}>{status.pineLabs}</dd></div>
            <div><dt>Fraud scoring</dt><dd className="ok">{status.fraudScoring}</dd></div>
            {status.runtime === 'browser' && <div><dt>Backend</dt><dd className="sim">running in your browser</dd></div>}
          </dl>
        )}
      </section>

      <section className="login-panel" aria-labelledby="pick">
        <h2 id="pick">Sign in as</h2>
        <div className="accounts">
          {accounts.map((a) => (
            <button key={a.email} className="account" disabled={busy} onClick={() => login(a.email, password)}>
              <span className={`role role-${a.role}`}>{a.role}</span>
              <strong>{a.name}</strong>
              <span className="muted">{ROLE_COPY[a.role]}</span>
            </button>
          ))}
        </div>
        <details className="manual">
          <summary>Sign in with email and password</summary>
          <form onSubmit={submit}>
            <label>Email<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="admin@demo.dev" required /></label>
            <label>Password<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
            <button className="btn" disabled={busy}>Sign in</button>
          </form>
        </details>
        {error && <p className="error" role="alert">{error}</p>}
      </section>
    </div>
  );
}
