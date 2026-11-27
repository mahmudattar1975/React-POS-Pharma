// SEC-07: single-company deployment. All four configured pharmacies belong to this one legal
// entity, so existing rows can be backfilled with a stable company key and a verified token that
// claims any other company is rejected before a route runs. The key is a stable identifier, never
// a display name, and is written to every tenant-owned SQL row (see schema.prisma).
export const DEFAULT_COMPANY_ID = 'cc-co-001';
