// routes/auth.ts
// POST /api/auth/login   — email + password → JWT
// GET  /api/auth/me      — current user + effective permissions
// GET  /api/auth/demo-accounts — list of seeded demo logins (for the login screen)

import { Router } from 'express';
import { findUserByEmail, verifyPassword, toPublic, listDemoAccounts } from '../auth/users';
import { issueToken, requireAuth } from '../auth/middleware';
import { permissionsFor } from '../auth/rbac';
import { recordAudit } from '../auth/audit';
import { config } from '../config';

export const authRouter = Router();

// Tiny fixed-window rate limiter for login attempts (per IP).
const attempts = new Map<string, { count: number; resetAt: number }>();
const WINDOW_MS = 60_000;
const MAX_ATTEMPTS = 10;

authRouter.post('/login', (req, res) => {
  const ip = req.ip ?? 'unknown';
  const now = Date.now();
  const a = attempts.get(ip);
  if (a && a.resetAt > now && a.count >= MAX_ATTEMPTS) {
    res.status(429).json({ success: false, error: 'Too many login attempts, try again in a minute' });
    return;
  }
  attempts.set(ip, a && a.resetAt > now ? { ...a, count: a.count + 1 } : { count: 1, resetAt: now + WINDOW_MS });

  const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
  const user = typeof email === 'string' ? findUserByEmail(email) : undefined;
  // Always run a hash comparison so response time doesn't reveal whether the email exists.
  const ok = verifyPassword(String(password ?? ''), user?.passwordHash ?? 'x:00');
  if (!user || !ok) {
    res.status(401).json({ success: false, error: 'Invalid email or password' });
    return;
  }
  const pub = toPublic(user);
  recordAudit({ actor: user.email, role: user.role, action: 'LOGIN', outcome: 'ALLOWED' });
  res.json({ success: true, data: { token: issueToken(pub), user: pub, permissions: permissionsFor(user.role) } });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ success: true, data: { user: req.user, permissions: permissionsFor(req.user!.role) } });
});

authRouter.get('/demo-accounts', (_req, res) => {
  res.json({ success: true, data: { accounts: listDemoAccounts(), password: config.demoPassword } });
});
