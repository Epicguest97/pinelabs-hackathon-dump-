// auth/users.ts
// User store with scrypt password hashing. In-memory for the demo; the function
// signatures are what a database-backed implementation would expose.

import crypto from 'crypto';
import { config, DEMO_MERCHANT_ID } from '../config';
import type { Role } from './rbac';

export interface User {
  id: string;
  email: string;
  name: string;
  role: Role;
  merchantId: string;
  passwordHash: string; // "salt:hash" (hex)
}

export type PublicUser = Omit<User, 'passwordHash'>;

const users = new Map<string, User>(); // email → user

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function seed(): void {
  const demo: Array<[string, string, Role]> = [
    ['admin@demo.dev', 'Asha (Admin)', 'admin'],
    ['analyst@demo.dev', 'Ravi (Finance Analyst)', 'analyst'],
    ['viewer@demo.dev', 'Neha (Support, read-only)', 'viewer'],
  ];
  for (const [email, name, role] of demo) {
    users.set(email, {
      id: `usr_${role}`,
      email,
      name,
      role,
      merchantId: DEMO_MERCHANT_ID,
      passwordHash: hashPassword(config.demoPassword),
    });
  }
}
seed();

export function findUserByEmail(email: string): User | undefined {
  return users.get(email.trim().toLowerCase());
}

export function findUserById(id: string): User | undefined {
  for (const u of users.values()) if (u.id === id) return u;
  return undefined;
}

export function toPublic(user: User): PublicUser {
  const { passwordHash: _omit, ...rest } = user;
  return rest;
}

export function listDemoAccounts(): Array<Pick<User, 'email' | 'name' | 'role'>> {
  return Array.from(users.values()).map(({ email, name, role }) => ({ email, name, role }));
}
