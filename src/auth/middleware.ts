// auth/middleware.ts
// JWT authentication + permission guards for Express routes.

import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

import { config } from '../config';
import { findUserById, toPublic, type PublicUser } from './users';
import { hasPermission, type Permission } from './rbac';
import { recordAudit } from './audit';

export interface TokenClaims {
  sub: string;
  role: string;
  mid: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    user?: PublicUser;
  }
}

export function issueToken(user: PublicUser): string {
  const claims: TokenClaims = { sub: user.id, role: user.role, mid: user.merchantId };
  return jwt.sign(claims, config.jwtSecret, {
    expiresIn: config.jwtTtl as jwt.SignOptions['expiresIn'],
    issuer: 'merchant-copilot',
  });
}

/** Resolve a bearer token to a user. Role is re-read from the store, never trusted from the token alone. */
export function userFromToken(token: string): PublicUser | null {
  try {
    const claims = jwt.verify(token, config.jwtSecret, { issuer: 'merchant-copilot' }) as TokenClaims;
    const user = findUserById(claims.sub);
    return user ? toPublic(user) : null;
  } catch {
    return null;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const user = token ? userFromToken(token) : null;
  if (!user) {
    res.status(401).json({ success: false, error: 'Authentication required', code: 'UNAUTHENTICATED' });
    return;
  }
  req.user = user;
  next();
}

/** Must run after requireAuth. Denials are written to the audit log. */
export function requirePermission(permission: Permission) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user || !hasPermission(user.role, permission)) {
      if (user) {
        recordAudit({
          actor: user.email,
          role: user.role,
          action: `${req.method} ${req.originalUrl}`,
          outcome: 'DENIED',
          detail: `missing permission ${permission}`,
        });
      }
      res.status(403).json({
        success: false,
        error: `Forbidden: your role (${user?.role ?? 'none'}) lacks "${permission}"`,
        code: 'FORBIDDEN',
      });
      return;
    }
    next();
  };
}
