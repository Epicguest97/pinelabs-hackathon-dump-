import { useState } from 'react';
import Chat from './Chat';
import Dashboard from './Dashboard';

type Tab = 'chat' | 'dashboard';

export default function App() {
  const [tab, setTab] = useState<Tab>('chat');
  const [unreadAlerts, setUnreadAlerts] = useState(0);

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', fontFamily: 'sans-serif' }}>
      <nav
        style={{
          background: '#fff',
          borderBottom: '1px solid #e5e7eb',
          padding: '10px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <strong style={{ fontSize: 16, color: '#111' }}>Pine Labs Merchant Co-pilot</strong>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            onClick={() => setTab('chat')}
            style={{
              padding: '6px 14px',
              borderRadius: 6,
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 600,
              background: tab === 'chat' ? '#534AB7' : '#f3f4f6',
              color: tab === 'chat' ? '#fff' : '#333',
            }}
          >
            Co-pilot Chat
          </button>
          <button
            onClick={() => setTab('dashboard')}
            style={{
              padding: '6px 14px',
              borderRadius: 6,
              border: 'none',
              cursor: 'pointer',
              fontSize: 13,
              fontWeight: 600,
              background: tab === 'dashboard' ? '#534AB7' : '#f3f4f6',
              color: tab === 'dashboard' ? '#fff' : '#333',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            Dashboard
            {unreadAlerts > 0 && (
              <span
                style={{
                  background: '#E24B4A',
                  color: '#fff',
                  borderRadius: 999,
                  padding: '1px 7px',
                  fontSize: 11,
                }}
              >
                {unreadAlerts}
              </span>
            )}
          </button>
        </div>
      </nav>

      <div style={{ flex: 1, background: '#fafafa' }}>
        {tab === 'chat' ? <Chat /> : <Dashboard onUnreadChange={setUnreadAlerts} />}
      </div>
    </div>
  );
}
