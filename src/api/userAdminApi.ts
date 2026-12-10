// Client for user/role administration on the local dotnet-pos service (the cashier table
// and its RBAC assignments live there). The browser never decides permissions - it asks;
// the service re-checks admin.users.manage / admin.roles.manage on every call and stamps
// audit columns from the verified identity.
import { useAuthStore } from '../store/authStore';
import type {
  AdminRole, AdminUser, CreateRolePayload, CreateUserPayload, PermissionCatalogItem,
  UpdateRolePayload, UpdateUserPayload,
} from '../types/userAdmin';

const BASE_URL = import.meta.env.VITE_POS_API_URL ?? 'http://localhost:5000';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().session?.token;
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = typeof body === 'string' ? body : body?.message ?? body?.title;
    throw new Error(message ?? `User admin request ${path} failed (${res.status})`);
  }
  return body as T;
}

export function listUsers(search = ''): Promise<AdminUser[]> {
  const query = search.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
  return request<AdminUser[]>(`/Cashier${query}`);
}

export function createUser(payload: CreateUserPayload): Promise<AdminUser> {
  return request<AdminUser>('/Cashier/Create', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateUser(id: number, payload: UpdateUserPayload): Promise<AdminUser> {
  return request<AdminUser>(`/Cashier/Update/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export function resetUserPassword(id: number, newPassword: string): Promise<void> {
  return request<void>(`/Cashier/ResetPassword/${id}`, { method: 'POST', body: JSON.stringify({ newPassword }) });
}

export function unlockUser(id: number): Promise<void> {
  return request<void>(`/Cashier/Unlock/${id}`, { method: 'POST' });
}

export function deactivateUser(id: number): Promise<void> {
  return request<void>(`/Cashier/Deactivate/${id}`, { method: 'POST' });
}

export function listRoles(): Promise<AdminRole[]> {
  return request<AdminRole[]>('/Roles');
}

export function createRole(payload: CreateRolePayload): Promise<AdminRole> {
  return request<AdminRole>('/Roles/Create', { method: 'POST', body: JSON.stringify(payload) });
}

export function updateRole(id: number, payload: UpdateRolePayload): Promise<AdminRole> {
  return request<AdminRole>(`/Roles/Update/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
}

export function setRolePermissions(id: number, codes: string[]): Promise<AdminRole> {
  return request<AdminRole>(`/Roles/SetPermissions/${id}`, { method: 'PUT', body: JSON.stringify({ codes }) });
}

export function deleteRole(id: number): Promise<void> {
  return request<void>(`/Roles/Delete/${id}`, { method: 'POST' });
}

export function listPermissions(): Promise<PermissionCatalogItem[]> {
  return request<PermissionCatalogItem[]>('/Permissions');
}
