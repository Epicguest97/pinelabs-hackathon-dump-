import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { api, getToken, setToken, ApiError } from './api';
import type { Delivery, FraudAlert, Notification, Session, Status } from './types';
import Login from './pages/Login';
import Overview from './pages/Overview';
import Payments from './pages/Payments';
import Settlements from './pages/Settlements';
import Fraud from './pages/Fraud';
import Notifications from './pages/Notifications';
import Assistant from './pages/Assistant';
import Audit from './pages/Audit';

// ─── App-wide context ────────────────────────────────────────────────────────

interface Toast { id: number; text: string; tone: 'ok' | 'error' | 'warn' }

interface Ctx {
  session: Session;
  can: (perm: string) => boolean;
  toast: (text: string, tone?: Toast['tone']) => void;
  /** Run an API action and show its error (403s included) as a toast. */
  attempt: <T>(fn: () => Promise<T>, success?: string) => Promise<T | undefined>;
  live: { notifications: Notification[]; deliveries: Record<string, Delivery>; alertTick: number; connected: boolean };
  status: Status | null;
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => useContext(AppCtx)!;

// ─── Navigation ──────────────────────────────────────────────────────────────

const PAGES = [
  { id: 'overview', label: 'Overview', hint: 'Revenue and access' },
  { id: 'payments', label: 'Payments & refunds', hint: 'Payment queries, refunds' },
  { id: 'settlements', label: 'Settlements', hint: 'Discrepancy analysis' },
  { id: 'fraud', label: 'Webhooks & fraud', hint: 'HMAC, risk scoring' },
  { id: 'notifications', label: 'Notifications', hint: 'Async delivery' },
  { id: 'assistant', label: 'AI assistant', hint: 'Tool calling' },
  { id: 'audit', label: 'Audit log', hint: 'Admin only' },
] as const;
type PageId = (typeof PAGES)[number]['id'];

const pageFromHash = (): PageId => {
  const h = window.location.hash.slice(1);
  return (PAGES.find((p) => p.id === h)?.id ?? 'overview') as PageId;
};

// ─── Live feed (Server-Sent Events) ──────────────────────────────────────────

function useLiveFeed(enabled: boolean, onNotification: (n: Notification) => void) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [deliveries, setDeliveries] = useState<Record<string, Delivery>>({});
  const [alertTick, setAlertTick] = useState(0);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const es = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(getToken() ?? '')}`);
    es.addEventListener('ready', () => setConnected(true));
    es.addEventListener('notification', (e) => {
      const n = JSON.parse((e as MessageEvent).data) as Notification;
      setNotifications((prev) => [n, ...prev].slice(0, 50));
      onNotification(n);
    });
    es.addEventListener('delivery', (e) => {
      const d = JSON.parse((e as MessageEvent).data) as Delivery;
      setDeliveries((prev) => ({ ...prev, [d.id]: d }));
    });
    es.addEventListener('alert', () => setAlertTick((t) => t + 1));
    es.onerror = () => setConnected(false);
    return () => es.close();
  }, [enabled, onNotification]);

  return { notifications, deliveries, alertTick, connected };
}

// ─── App ─────────────────────────────────────────────────────────────────────

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [booting, setBooting] = useState(Boolean(getToken()));
  const [page, setPage] = useState<PageId>(pageFromHash);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [status, setStatus] = useState<Status | null>(null);

  const toast = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, text, tone }].slice(-4));
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 6000 : 4000);
  }, []);

  const logout = useCallback(() => {
    setToken(null);
    setSession(null);
  }, []);

  useEffect(() => {
    api<Status>('/demo/status').then(setStatus).catch(() => undefined);
    const onHash = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHash);
    window.addEventListener('mc:logout', logout);
    if (getToken()) {
      api<Session>('/auth/me').then(setSession).catch(() => setToken(null)).finally(() => setBooting(false));
    }
    return () => {
      window.removeEventListener('hashchange', onHash);
      window.removeEventListener('mc:logout', logout);
    };
  }, [logout]);

  const onNotification = useCallback(
    (n: Notification) => toast(n.title, n.severity === 'critical' ? 'error' : n.severity === 'warning' ? 'warn' : 'ok'),
    [toast]
  );
  const live = useLiveFeed(Boolean(session), onNotification);

  if (booting) return null;
  if (!session) {
    return <Login status={status} onLogin={(token, s) => { setToken(token); setSession(s); }} />;
  }

  const can = (perm: string) => session.permissions.includes(perm);
  const attempt: Ctx['attempt'] = async (fn, success) => {
    try {
      const r = await fn();
      if (success) toast(success);
      return r;
    } catch (err) {
      const e = err as ApiError;
      toast(e.status === 403 ? `403 · ${e.message}` : e.message, 'error');
      return undefined;
    }
  };

  const resetDemo = () => attempt(() => api('/demo/reset', { method: 'POST' }), 'Demo data reset').then(() => window.location.reload());

  return (
    <AppCtx.Provider value={{ session, can, toast, attempt, live, status }}>
      <div className="shell">
        <aside className="sidebar">
          <div className="brand">
            <span className="brand-mark" aria-hidden>₹</span>
            <div>
              <strong>Merchant Co-pilot</strong>
              <span>Pine Labs hackathon</span>
            </div>
          </div>
          <nav aria-label="Workflows">
            {PAGES.map((p) => (
              <a key={p.id} href={`#${p.id}`} className={page === p.id ? 'active' : ''} aria-current={page === p.id ? 'page' : undefined}>
                <span>{p.label}</span>
                <small>{p.hint}</small>
              </a>
            ))}
          </nav>
          <div className="who">
            <div className="who-name">{session.user.name}</div>
            <div className="who-meta">
              <span className={`role role-${session.user.role}`}>{session.user.role}</span>
              <span className={`dot ${live.connected ? 'on' : ''}`} title={live.connected ? 'Live feed connected' : 'Live feed disconnected'} />
              <span className="muted">{live.connected ? 'live' : 'offline'}</span>
            </div>
            <div className="who-actions">
              <button className="link" onClick={logout}>Switch role</button>
              {can('demo:reset') && <button className="link" onClick={resetDemo}>Reset demo data</button>}
            </div>
          </div>
        </aside>

        <main className="main">
          {page === 'overview' && <Overview />}
          {page === 'payments' && <Payments />}
          {page === 'settlements' && <Settlements />}
          {page === 'fraud' && <Fraud />}
          {page === 'notifications' && <Notifications />}
          {page === 'assistant' && <Assistant />}
          {page === 'audit' && <Audit />}
        </main>
      </div>

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast-${t.tone}`}>{t.text}</div>
        ))}
      </div>
    </AppCtx.Provider>
  );
}

/** Page header with an optional note about which permission an action needs. */
export function PageHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}

/** Shown next to actions the current role can't perform. The button still works, so the server's 403 is visible. */
export function Lock({ perm }: { perm: string }) {
  const { can } = useApp();
  if (can(perm)) return null;
  return <span className="lock" title={`Your role lacks ${perm}. Try it anyway to see the server reject it.`}>needs {perm}</span>;
}
