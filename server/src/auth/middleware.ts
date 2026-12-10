import type { RequestHandler } from 'express';
import type { AuthConfig } from './config.js';
import { verifyToken } from './verifyToken.js';
import { runWithActor } from '../auditContext.js';
import { prisma } from '../db/prisma.js';
import { tenantOf } from '../tenant.js';
import type { PermissionCode } from './permissions.js';

function bearerToken(header: string | undefined): string | null {
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1]?.trim() || null;
}

// Deny by default. Every /api/* route passes through this before any router is reached.
export function requireAuth(config: AuthConfig): RequestHandler {
  return async (req, res, next) => {
    const token = bearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({ error: 'authentication_required' });
      return;
    }
    try {
      req.auth = await verifyToken(token, config);
      // Everything downstream (routes, Prisma extension stamping) reads the actor from here.
      runWithActor({ id: req.auth.cashierId, username: req.auth.username || req.auth.fullName }, () => next());
    } catch {
      // Do not leak whether the token was expired, unsigned or malformed.
      res.status(401).json({ error: 'invalid_token' });
    }
  };
}

// Function-level authorization. Roles are compared case-insensitively; admin implies all roles.
export function requireRoles(...allowed: string[]): RequestHandler {
  const allowedRoles = allowed.map((role) => role.toLowerCase());
  return (req, res, next) => {
    const principal = req.auth;
    if (!principal) {
      res.status(403).json({ error: 'forbidden' });
      return;
    }
    const roles = principal.roles.map((role) => role.toLowerCase());
    if (principal.isAdmin || roles.some((role) => allowedRoles.includes(role))) {
      next();
      return;
    }
    res.status(403).json({ error: 'forbidden' });
  };
}

export const requireAdmin = requireRoles('admin');

// Fine-grained authorization (RBAC): the token's permission snapshot is only a
// UI hint - every protected write re-checks the database (company-scoped role grants
// plus direct allow/deny overrides), so a role change takes effect on the next request
// even inside a 12-hour JWT. There is no IsAdmin bypass: administrators hold the ADMIN
// role (seeded/backfilled, and kept in sync from the IsAdmin flag in dotnet-pos), whose
// matrix grants every code.
export function requirePermission(code: PermissionCode): RequestHandler {
  return async (req, res, next) => {
    const principal = req.auth;
    if (!principal) {
      res.status(401).json({ error: 'authentication_required' });
      return;
    }
    try {
      const tenant = tenantOf(req);
      const [roleRows, overrides] = await Promise.all([
        prisma.cashierRole.findMany({
          where: { cashierId: principal.cashierId, role: { companyId: tenant.companyId, isActive: true } },
          select: { role: { select: { permissions: { select: { permissionCode: true } } } } },
        }),
        prisma.cashierPermissionOverride.findMany({
          where: { cashierId: principal.cashierId },
          select: { permissionCode: true, isAllow: true },
        }),
      ]);
      const wanted = code.toLowerCase();
      let allowed = roleRows.some((row) => row.role.permissions.some((p) => p.permissionCode.toLowerCase() === wanted));
      for (const override of overrides) {
        if (override.permissionCode.toLowerCase() === wanted) allowed = override.isAllow;
      }
      if (!allowed) {
        res.status(403).json({ error: 'forbidden_permission', required: code });
        return;
      }
      next();
    } catch (err) {
      console.error(`[auth] permission check failed for ${code}:`, err);
      res.status(502).json({ error: 'Could not verify permissions right now.' });
    }
  };
}
