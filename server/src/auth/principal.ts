import type { JWTPayload } from 'jose';

// The authenticated principal is derived only from a verified JWT. Client-supplied identity
// fields (cashierName, userId, roles) are never copied into this object.
export interface Principal {
  cashierId: number;
  username: string;
  fullName: string;
  roles: string[];
  // Permission snapshot from the token (UI visibility only; requirePermission re-checks
  // the database for every protected write). Empty for legacy tokens minted before RBAC.
  permissions: string[];
  // PermissionVersion at issuance; a mismatch with the database means the snapshot is
  // stale (role changes bump it immediately in dotnet-pos).
  permVersion: number | null;
  isAdmin: boolean;
  claims: JWTPayload;
  // SEC-07: optional in development (legacy tokens); required in production by AuthConfig.
  // Derived only from verified claims, never from the request body or a local file.
  companyId?: string;
  branchId?: string;
}

declare global {
  namespace Express {
    interface Request {
      auth?: Principal;
    }
  }
}
