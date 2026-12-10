// Small fetch wrapper: attaches the JWT, unwraps { success, data }, raises ApiError.

const TOKEN_KEY = 'mc_token';

/** Static build (GitHub Pages): no server; the backend modules run in the browser. */
export const STATIC_MODE = import.meta.env.VITE_STATIC === 'true';
const backend = STATIC_MODE ? import('./static/backend') : null;

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

export const getToken = () => localStorage.getItem(TOKEN_KEY);
export const setToken = (t: string | null) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export async function api<T>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken();
  const method = opts.method ?? (opts.body ? 'POST' : 'GET');
  let res: { ok: boolean; status: number };
  let json: { success?: boolean; error?: string; code?: string; data?: unknown };
  if (backend) {
    const r = await (await backend).handle(method, path, opts.body, token);
    res = { ok: r.status < 400, status: r.status };
    json = r.body as typeof json;
  } else {
    const r = await fetch(`/api${path}`, {
      method,
      headers: {
        ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    res = r;
    json = await r.json().catch(() => ({}));
  }
  if (!res.ok || json.success === false) {
    if (res.status === 401 && token) window.dispatchEvent(new Event('mc:logout'));
    throw new ApiError(res.status, json.error ?? `Request failed (${res.status})`, json.code);
  }
  return (json.data ?? json) as T;
}

export interface FeedHandlers {
  ready: () => void;
  error: () => void;
  notification: (n: unknown) => void;
  delivery: (d: unknown) => void;
  alert: (a: unknown) => void;
}

/** Live notification feed: Server-Sent Events from the API, or the in-browser event bus in static mode. */
export function openLiveFeed(h: FeedHandlers): () => void {
  if (backend) {
    let close = () => {};
    let cancelled = false;
    backend.then((b) => {
      if (cancelled) return;
      close = b.subscribe(h);
      h.ready();
    });
    return () => { cancelled = true; close(); };
  }
  const es = new EventSource(`/api/notifications/stream?token=${encodeURIComponent(getToken() ?? '')}`);
  es.addEventListener('ready', h.ready);
  es.addEventListener('notification', (e) => h.notification(JSON.parse((e as MessageEvent).data)));
  es.addEventListener('delivery', (e) => h.delivery(JSON.parse((e as MessageEvent).data)));
  es.addEventListener('alert', (e) => h.alert(JSON.parse((e as MessageEvent).data)));
  es.onerror = h.error;
  return () => es.close();
}

export const rupees = (paise: number) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
};
