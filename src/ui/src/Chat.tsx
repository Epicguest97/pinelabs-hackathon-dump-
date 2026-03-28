// ui/src/Chat.tsx
// The merchant chat interface.
//
// State:
//   messages[]   — conversation history displayed on screen
//   input        — current text in the input box
//   loading      — true while waiting for agent response
//   sessionId    — UUID identifying this browser tab's conversation
//   alerts       — unread fraud alert count (polled every 30s)
//
// The component persists sessionId in localStorage so refreshing the page
// doesn't lose the conversation context (server memory is keyed by sessionId).

import { useState, useEffect, useRef } from 'react';
import { v4 as uuidv4 } from 'uuid';

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  toolsUsed?: string[];
  createdAt: string;
}

const MERCHANT_ID = 'DEMO_MERCHANT'; // Replace with real auth in production
const API_BASE = 'http://localhost:3001/api';

export default function Chat() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [unreadAlerts, setUnreadAlerts] = useState(0);
  const [sessionId] = useState(() => {
    const stored = localStorage.getItem('sessionId');
    if (stored) return stored;
    const id = uuidv4();
    localStorage.setItem('sessionId', id);
    return id;
  });
  const bottomRef = useRef<HTMLDivElement>(null);

  // Scroll to bottom whenever messages change
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Poll for unread fraud alerts every 30 seconds
  useEffect(() => {
    const fetchAlerts = async () => {
      try {
        const res = await fetch(
          `${API_BASE}/alerts?merchantId=${MERCHANT_ID}&unread=true`
        );
        const data = await res.json();
        if (data.success) setUnreadAlerts(data.data.unreadCount);
      } catch {
        // Silently fail — alert count is non-critical
      }
    };
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 30_000);
    return () => clearInterval(interval);
  }, []);

  const sendMessage = async () => {
    const text = input.trim();
    if (!text || loading) return;

    const userMsg: Message = {
      id: uuidv4(),
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setLoading(true);

    try {
      const res = await fetch(`${API_BASE}/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, merchantId: MERCHANT_ID, message: text }),
      });

      const data = await res.json();

      if (data.success) {
        const assistantMsg: Message = {
          id: uuidv4(),
          role: 'assistant',
          content: data.data.reply,
          toolsUsed: data.data.toolsUsed,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, assistantMsg]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: uuidv4(),
            role: 'assistant',
            content: `Sorry, something went wrong: ${data.error}`,
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: uuidv4(),
          role: 'assistant',
          content: 'Connection error. Is the server running?',
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const clearChat = async () => {
    await fetch(`${API_BASE}/chat/${sessionId}`, { method: 'DELETE' });
    localStorage.removeItem('sessionId');
    window.location.reload();
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', maxWidth: 800, margin: '0 auto', fontFamily: 'sans-serif' }}>

      {/* Header */}
      <div style={{ padding: '16px 20px', borderBottom: '1px solid #eee', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <strong style={{ fontSize: 18 }}>Merchant Co-pilot</strong>
          <span style={{ marginLeft: 8, fontSize: 12, color: '#888' }}>Pine Labs UAT</span>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          {unreadAlerts > 0 && (
            <span style={{ background: '#E24B4A', color: '#fff', borderRadius: 12, padding: '2px 10px', fontSize: 13, fontWeight: 600 }}>
              {unreadAlerts} alert{unreadAlerts > 1 ? 's' : ''}
            </span>
          )}
          <button onClick={clearChat} style={{ fontSize: 12, color: '#888', background: 'none', border: '1px solid #ddd', borderRadius: 6, padding: '4px 10px', cursor: 'pointer' }}>
            New chat
          </button>
        </div>
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
        {messages.length === 0 && (
          <div style={{ color: '#aaa', textAlign: 'center', marginTop: 60, fontSize: 15 }}>
            <p>Ask me anything about your payments.</p>
            <p style={{ fontSize: 13, marginTop: 8 }}>
              Try: "Show me today's failed payments" · "Refund order PL-XXX" · "Why is my settlement short?"
            </p>
          </div>
        )}
        {messages.map((msg) => (
          <div key={msg.id} style={{ display: 'flex', justifyContent: msg.role === 'user' ? 'flex-end' : 'flex-start' }}>
            <div style={{
              maxWidth: '80%',
              padding: '10px 14px',
              borderRadius: msg.role === 'user' ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
              background: msg.role === 'user' ? '#534AB7' : '#f4f4f4',
              color: msg.role === 'user' ? '#fff' : '#222',
              fontSize: 14,
              lineHeight: 1.5,
              whiteSpace: 'pre-wrap',
            }}>
              {msg.content}
              {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                <div style={{ marginTop: 6, fontSize: 11, opacity: 0.6 }}>
                  via: {msg.toolsUsed.join(', ')}
                </div>
              )}
            </div>
          </div>
        ))}
        {loading && (
          <div style={{ display: 'flex', justifyContent: 'flex-start' }}>
            <div style={{ background: '#f4f4f4', borderRadius: '16px 16px 16px 4px', padding: '10px 16px', fontSize: 14, color: '#888' }}>
              Thinking...
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div style={{ padding: '12px 16px', borderTop: '1px solid #eee', display: 'flex', gap: 8 }}>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && sendMessage()}
          placeholder="Ask about payments, settlements, refunds..."
          disabled={loading}
          style={{
            flex: 1,
            padding: '10px 14px',
            borderRadius: 8,
            border: '1px solid #ddd',
            fontSize: 14,
            outline: 'none',
          }}
        />
        <button
          onClick={sendMessage}
          disabled={loading || !input.trim()}
          style={{
            padding: '10px 20px',
            background: '#534AB7',
            color: '#fff',
            border: 'none',
            borderRadius: 8,
            fontSize: 14,
            cursor: 'pointer',
            opacity: loading || !input.trim() ? 0.5 : 1,
          }}
        >
          Send
        </button>
      </div>
    </div>
  );
}
