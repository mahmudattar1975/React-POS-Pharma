// RBAC administration contracts (dotnet-pos Cashier/Roles/Permissions controllers).
// Field names mirror the server DTOs (camelCase JSON); the server is the authority and
// re-validates every assignment against the caller's company.

export interface AdminUser {
  id: number;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  isAdmin: boolean;
  defaultBranchId: string | null;
  branchIds: string[];
  roleIds: number[];
  roleCodes: string[];
  mustChangePassword: boolean;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  permissionVersion: number;
  permissionOverrides: PermissionOverride[];
}

export interface PermissionOverride {
  code: string;
  isAllow: boolean;
}

export interface AdminRole {
  id: number;
  code: string;
  nameEn: string;
  nameAr: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  permissions: string[];
  userCount: number;
}

export interface PermissionCatalogItem {
  code: string;
  module: string;
  nameEn: string;
  nameAr: string | null;
}

export interface CreateUserPayload {
  username: string;
  password: string;
  fullName: string;
  email?: string | null;
  phone?: string | null;
  isAdmin?: boolean;
  defaultBranchId?: string | null;
  branchIds?: string[];
  roleIds?: number[];
  permissionOverrides?: PermissionOverride[];
}

export interface UpdateUserPayload {
  fullName?: string;
  email?: string | null;
  phone?: string | null;
  isActive?: boolean;
  isAdmin?: boolean;
  defaultBranchId?: string | null;
  branchIds?: string[];
  roleIds?: number[];
  permissionOverrides?: PermissionOverride[];
}

export interface CreateRolePayload {
  code: string;
  nameEn: string;
  nameAr: string;
  description?: string | null;
  permissions?: string[];
}

export interface UpdateRolePayload {
  nameEn?: string;
  nameAr?: string;
  description?: string | null;
  isActive?: boolean;
}
