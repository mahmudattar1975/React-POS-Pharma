import { PrismaClient } from '@prisma/client';
import { currentActor } from '../auditContext.js';

// One client for the whole process - PrismaClient already pools connections internally, so a
// per-request instance would just waste connections (the standard Prisma guidance for long-lived
// server processes, as opposed to serverless functions).
//
// Audit stamping: every model in this schema carries CreatedBy/UpdatedBy (migration
// 20261210130000). The extension stamps them from the request actor (auditContext, set by
// requireAuth) so individual routes cannot forget - creates get CreatedBy only (UpdatedBy
// stays NULL until the first modification), updates get UpdatedBy. Raw-SQL writers
// ($queryRaw/$executeRaw) bypass extensions by design; those routes stamp explicitly.
// Background work has no request actor and stamps 'system'.
const base = new PrismaClient();

type DataRecord = Record<string, unknown>;

function stampCreate(data: unknown, actor: { id: number | null; username: string }): void {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const record = data as DataRecord;
  if (record.createdBy === undefined || record.createdBy === null) record.createdBy = actor.username;
  if (actor.id !== null && (record.createdById === undefined || record.createdById === null)) record.createdById = actor.id;
}

function stampUpdate(data: unknown, actor: { id: number | null; username: string }): void {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return;
  const record = data as DataRecord;
  record.updatedBy = actor.username;
  if (actor.id !== null) record.updatedById = actor.id;
}

export const prisma = base.$extends({
  query: {
    $allModels: {
      async $allOperations({ operation, args, query }) {
        const actor = currentActor();
        const a = args as { data?: unknown; create?: unknown; update?: unknown };
        switch (operation) {
          case 'create':
            stampCreate(a.data, actor);
            break;
          case 'createMany':
            if (Array.isArray(a.data)) for (const row of a.data) stampCreate(row, actor);
            break;
          case 'update':
          case 'updateMany':
            stampUpdate(a.data, actor);
            break;
          case 'upsert':
            stampCreate(a.create, actor);
            stampUpdate(a.update, actor);
            break;
          default:
            break;
        }
        return query(args);
      },
    },
  },
  // Call sites pass this client to helpers typed for the plain PrismaClient; the cast keeps
  // those signatures while the extension above still stamps at runtime.
}) as unknown as PrismaClient;
