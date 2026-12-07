import { useState, useEffect, useCallback } from 'react';

interface FraudAlert {
  id: string;
  eventId: string;
  merchantId: string;
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
  reason: string;
  flags: string[];
  amount: number;
  currency: string;
  createdAt: string;
  acknowledged: boolean;
}

interface HealthStatus {
  status: string;
  activeSessions: number;
  timestamp: string;
}

const MERCHANT_ID = 'DEMO_MERCHANT';
const API_BASE = 'http://localhost:3001/api';

const RISK_COLORS: Record<FraudAlert['risk'], { bg: string; fg: string }> = {
  HIGH: { bg: '#FEE2E2', fg: '#B91C1C' },
  MEDIUM: { bg: '#FEF3C7', fg: '#B45309' },
  LOW: { bg: '#DCFCE7', fg: '#15803D' },
};

export default function Dashboard({ onUnreadChange }: { onUnreadChange?: (count: number) => void }) {
  const [alerts, setAlerts] = useState<FraudAlert[]>([]);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [alertsRes, healthRes] = await Promise.all([
        fetch(`${API_BASE}/alerts?merchantId=${MERCHANT_ID}`),
        fetch(`${API_BASE}/health`),
      ]);
      const alertsJson = await alertsRes.json();
      const healthJson = await healthRes.json();

      if (alertsJson.success) {
        setAlerts(alertsJson.data.alerts);
        onUnreadChange?.(alertsJson.data.unreadCount);
      }
      setHealth(healthJson);
      setError(null);
    } catch {
      setError('Could not reach backend at http://localhost:3001. Is `npm run dev` running?');
    } finally {
      setLoading(false);
    }
  }, [onUnreadChange]);

  useEffect(() => {
    loadData();
    const id = setInterval(loadData, 15_000);
    return () => clearInterval(id);
  }, [loadData]);

  const acknowledge = async (alertId: string) => {
    try {
      const res = await fetch(`${API_BASE}/alerts/${alertId}/ack`, { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        await loadData();
      }
    } catch {
      // Ignore transient ack error
    }
  };

  const unreadCount = alerts.filter((a) => !a.acknowledged).length;

  return (
    <div style={{ maxWidth: 880, margin: '0 auto', padding: '24px 20px', fontFamily: 'sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20 }}>Fraud &amp; Operations Dashboard</h2>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#666' }}>
            Merchant: <code>{MERCHANT_ID}</code>
          </p>
        </div>
        <button
          onClick={loadData}
          style={{
            padding: '6px 14px',
            borderRadius: 6,
            border: '1px solid #ddd',
            background: '#fff',
            cursor: 'pointer',
            fontSize: 13,
          }}
        >
          Refresh
        </button>
      </div>

      {error && (
        <div style={{ padding: 12, borderRadius: 8, background: '#FEE2E2', color: '#B91C1C', marginBottom: 16, fontSize: 13 }}>
          {error}
        </div>
      )}

      {/* Summary cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 24 }}>
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#666' }}>Backend Status</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: health?.status === 'ok' ? '#15803D' : '#B91C1C' }}>
            {health ? health.status.toUpperCase() : 'OFFLINE'}
          </div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#666' }}>Unread Fraud Alerts</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4, color: unreadCount > 0 ? '#B91C1C' : '#111' }}>
            {unreadCount}
          </div>
        </div>
        <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, padding: 16 }}>
          <div style={{ fontSize: 12, color: '#666' }}>Active Chat Sessions</div>
          <div style={{ fontSize: 20, fontWeight: 700, marginTop: 4 }}>
            {health?.activeSessions ?? 0}
          </div>
        </div>
      </div>

      {/* Alerts list */}
      <div style={{ background: '#fff', border: '1px solid #e5e7eb', borderRadius: 10, overflow: 'hidden' }}>
        <div style={{ padding: '12px 16px', borderBottom: '1px solid #e5e7eb', fontWeight: 600, fontSize: 14 }}>
          Fraud Alerts ({alerts.length})
        </div>

        {loading ? (
          <div style={{ padding: 24, textAlign: 'center', color: '#888', fontSize: 14 }}>Loading alerts...</div>
        ) : alerts.length === 0 ? (
          <div style={{ padding: 32, textAlign: 'center', color: '#888', fontSize: 14 }}>
            No fraud alerts yet. Send a test webhook to <code>POST /webhook/pinelabs</code> to trigger anomaly scoring.
          </div>
        ) : (
          <div>
            {alerts.map((alert) => {
              const badge = RISK_COLORS[alert.risk];
              return (
                <div
                  key={alert.id}
                  style={{
                    padding: '14px 16px',
                    borderBottom: '1px solid #f3f4f6',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'flex-start',
                    gap: 12,
                    opacity: alert.acknowledged ? 0.6 : 1,
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                      <span
                        style={{
                          background: badge.bg,
                          color: badge.fg,
                          fontSize: 11,
                          fontWeight: 700,
                          padding: '2px 8px',
                          borderRadius: 999,
                        }}
                      >
                        {alert.risk}
                      </span>
                      <strong style={{ fontSize: 14 }}>
                        {alert.currency} {(alert.amount / 100).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </strong>
                      <span style={{ fontSize: 12, color: '#888' }}>
                        {new Date(alert.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div style={{ fontSize: 13, color: '#222', marginBottom: 6 }}>{alert.reason}</div>
                    {alert.flags.length > 0 && (
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        {alert.flags.map((flag) => (
                          <span
                            key={flag}
                            style={{ fontSize: 11, background: '#f3f4f6', color: '#555', padding: '2px 6px', borderRadius: 4 }}
                          >
                            {flag}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                  {!alert.acknowledged ? (
                    <button
                      onClick={() => acknowledge(alert.id)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: 6,
                        border: '1px solid #534AB7',
                        background: '#fff',
                        color: '#534AB7',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Acknowledge
                    </button>
                  ) : (
                    <span style={{ fontSize: 12, color: '#888', whiteSpace: 'nowrap' }}>Acknowledged</span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
