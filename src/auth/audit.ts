// auth/audit.ts
// Append-only audit trail for sensitive operations and access denials.

import crypto from 'crypto';

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  outcome: 'ALLOWED' | 'DENIED';
  detail?: string;
}

const MAX_ENTRIES = 500;
let entries: AuditEntry[] = [];

export function recordAudit(entry: Omit<AuditEntry, 'id' | 'at'>): AuditEntry {
  const full: AuditEntry = { id: crypto.randomUUID(), at: new Date().toISOString(), ...entry };
  entries.push(full);
  if (entries.length > MAX_ENTRIES) entries = entries.slice(-MAX_ENTRIES);
  return full;
}

export function listAudit(limit = 100): AuditEntry[] {
  return entries.slice(-limit).reverse();
}

export function clearAudit(): void {
  entries = [];
}
