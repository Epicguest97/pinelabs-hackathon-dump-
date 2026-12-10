// auth/rbac.ts
// Role-based access control. Roles map to a set of permissions; routes check
// permissions (not roles) so adding a role never requires touching route code.

export type Role = 'admin' | 'analyst' | 'viewer';

export type Permission =
  | 'payments:read'
  | 'settlements:read'
  | 'settlements:analyze'
  | 'alerts:read'
  | 'alerts:ack'
  | 'notifications:read'
  | 'webhooks:simulate'
  | 'refunds:create'
  | 'orders:cancel'
  | 'audit:read'
  | 'demo:reset';

const VIEWER: Permission[] = ['payments:read', 'settlements:read', 'alerts:read', 'notifications:read'];
const ANALYST: Permission[] = [...VIEWER, 'settlements:analyze', 'alerts:ack', 'webhooks:simulate'];
const ADMIN: Permission[] = [...ANALYST, 'refunds:create', 'orders:cancel', 'audit:read', 'demo:reset'];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  viewer: new Set(VIEWER),
  analyst: new Set(ANALYST),
  admin: new Set(ADMIN),
};

export function hasPermission(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.has(permission) ?? false;
}

export function permissionsFor(role: Role): Permission[] {
  return Array.from(ROLE_PERMISSIONS[role] ?? []);
}

export function isRole(value: unknown): value is Role {
  return value === 'admin' || value === 'analyst' || value === 'viewer';
}
