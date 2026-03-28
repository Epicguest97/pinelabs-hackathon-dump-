// agent/memory.ts
// Manages per-session conversation memory so each merchant browser tab
// gets its own isolated chat history with the agent.
//
// In UAT we use a simple in-memory Map. For production, swap the Map
// for a Redis-backed store by changing only this file.

import { BufferMemory, ChatMessageHistory } from 'langchain/memory';

interface SessionEntry {
  memory: BufferMemory;
  lastActiveAt: Date;
}

// Map of sessionId → conversation memory
const sessions = new Map<string, SessionEntry>();

// How long a session lives without activity before being purged
const SESSION_TTL_MS = 30 * 60 * 1000; // 30 minutes

/**
 * Get or create a BufferMemory instance for a session.
 * Call this at the start of every agent invocation.
 */
export function getOrCreateMemory(sessionId: string): BufferMemory {
  const existing = sessions.get(sessionId);

  if (existing) {
    existing.lastActiveAt = new Date();
    return existing.memory;
  }

  const memory = new BufferMemory({
    chatHistory: new ChatMessageHistory(),
    returnMessages: true,
    memoryKey: 'chat_history',
    inputKey: 'input',
    outputKey: 'output',
  });

  sessions.set(sessionId, { memory, lastActiveAt: new Date() });
  return memory;
}

/**
 * Clear a specific session (e.g. when merchant clicks "New chat").
 */
export function clearSession(sessionId: string): void {
  sessions.delete(sessionId);
}

/**
 * Purge all sessions older than SESSION_TTL_MS.
 * Call this on a timer (see server.ts).
 */
export function purgeExpiredSessions(): number {
  const now = Date.now();
  let purged = 0;
  for (const [id, entry] of sessions.entries()) {
    if (now - entry.lastActiveAt.getTime() > SESSION_TTL_MS) {
      sessions.delete(id);
      purged++;
    }
  }
  return purged;
}

/**
 * How many active sessions exist right now (useful for health check endpoint).
 */
export function activeSessionCount(): number {
  return sessions.size;
}
