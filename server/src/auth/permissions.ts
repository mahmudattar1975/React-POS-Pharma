// Permission catalogue codes (RBAC Phase 1). The database seed (migration
// 20261210170000_rbac_users_permissions) is the runtime authority; this list mirrors it
// so enforcement code can reference codes type-safely. Keep the two in sync when adding
// a permission: seed row + code here + role matrix entries.
export const PERMISSION_CODES = [
  'pos.sale.create',
  'pos.sale.void',
  'pos.return.create',
  'pos.price.override',
  'pos.discount.manual',
  'pos.payment.adjust',
  'shift.open',
  'shift.close',
  'shift.paidInOut',
  'shift.viewOthers',
  'inventory.items.edit',
  'inventory.items.import',
  'inventory.items.delete',
  'inventory.stock.adjust',
  'inventory.transfers.request',
  'inventory.transfers.approve',
  'inventory.transfers.reject',
  'purchasing.invoice.create',
  'purchasing.invoice.approve',
  'purchasing.returns.create',
  'purchasing.vendors.edit',
  'delivery.orders.create',
  'delivery.orders.dispatch',
  'delivery.couriers.manage',
  'delivery.settings.edit',
  'masters.brands.edit',
  'masters.units.edit',
  'masters.locations.edit',
  'masters.categories.edit',
  'masters.manufacturers.edit',
  'masters.scientificMaterials.edit',
  'reports.view',
  'reports.financial',
  'settings.hardware.edit',
  'settings.branches.edit',
  'settings.zatca',
  'settings.rsd',
  'settings.wasfaty',
  'admin.users.manage',
  'admin.roles.manage',
  'admin.audit.view',
  'incentives.items.manage',
  'incentives.records.create',
  'notifications.manage',
] as const;

export type PermissionCode = (typeof PERMISSION_CODES)[number];

export const SYSTEM_ROLE_CODES = [
  'ADMIN',
  'PHARMACIST',
  'CASHIER',
  'INVENTORY_MANAGER',
  'PURCHASING_OFFICER',
  'REPORT_VIEWER',
  'DELIVERY_SUPERVISOR',
  'AUDITOR',
  'ACCOUNTANT',
] as const;

export type SystemRoleCode = (typeof SYSTEM_ROLE_CODES)[number];
