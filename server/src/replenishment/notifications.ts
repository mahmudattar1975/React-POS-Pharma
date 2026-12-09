// Phase 4 replenishment: derived in-app notifications (no stored feed table in this phase).
// Everything is computed live from the ledgers with the same tenant scoping as the routes:
//   HQ admin  -> SLA breaches on submitted requests (critical 4h, otherwise 24h, design §6.3)
//                and overdue sent POs (expected date passed, not received)
//   branch    -> HQ decisions awaiting action + items at critical cover (daily-reminder proxy)
// No WhatsApp/email here by design decision (design §16 Q10) — the bell surfaces in-app.
import type { PrismaClient } from '@prisma/client';
import { getBranchShortage } from './shortage.js';

export type NotificationType =
  | 'sla_breach'
  | 'po_overdue'
  | 'request_decided'
  | 'low_cover';

export interface ReplenishmentNotification {
  type: NotificationType;
  severity: 'critical' | 'warning' | 'info';
  branchId: string | null;
  requestNo: string | null;
  poNo: string | null;
  itemName: string | null;
  ageHours: number | null;
  expectedDate: string | null;
}

const CRITICAL_SLA_HOURS = 4;
const NORMAL_SLA_HOURS = 24;

export async function buildNotifications(
  db: PrismaClient,
  args: { companyId: string; branchId: string; isAdmin: boolean },
): Promise<{ generatedAt: string; items: ReplenishmentNotification[] }> {
  const now = Date.now();
  const items: ReplenishmentNotification[] = [];
  const hoursSince = (d: Date) => Math.round(((now - d.getTime()) / 3_600_000) * 10) / 10;

  if (args.isAdmin) {
    const submitted = await db.replenishmentRequest.findMany({
      where: { companyId: args.companyId, status: 'submitted' },
      select: { requestNo: true, branchId: true, priority: true, submittedAt: true },
      orderBy: { submittedAt: 'asc' },
      take: 200,
    });
    for (const req of submitted) {
      const age = hoursSince(req.submittedAt);
      const limit = req.priority === 'critical' ? CRITICAL_SLA_HOURS : NORMAL_SLA_HOURS;
      if (age >= limit) {
        items.push({
          type: 'sla_breach',
          severity: req.priority === 'critical' ? 'critical' : 'warning',
          branchId: req.branchId,
          requestNo: req.requestNo,
          poNo: null,
          itemName: null,
          ageHours: age,
          expectedDate: null,
        });
      }
    }

    const overduePos = await db.purchaseOrder.findMany({
      where: {
        companyId: args.companyId,
        status: { in: ['sent', 'confirmed', 'partially_received'] },
        expectedDate: { lt: new Date() },
      },
      select: { poNo: true, branchId: true, expectedDate: true },
      orderBy: { expectedDate: 'asc' },
      take: 100,
    });
    for (const po of overduePos) {
      items.push({
        type: 'po_overdue',
        severity: 'warning',
        branchId: po.branchId,
        requestNo: null,
        poNo: po.poNo,
        itemName: null,
        ageHours: po.expectedDate ? hoursSince(po.expectedDate) : null,
        expectedDate: po.expectedDate ? po.expectedDate.toISOString().slice(0, 10) : null,
      });
    }
  }

  // Decisions HQ made that the branch has not yet received — for the branch user (own branch),
  // and visible to HQ as pipeline state.
  const decided = await db.replenishmentRequest.findMany({
    where: {
      companyId: args.companyId,
      status: { in: ['approved', 'partially_approved', 'allocated', 'rejected'] },
      ...(args.isAdmin ? {} : { branchId: args.branchId }),
    },
    select: { requestNo: true, branchId: true, status: true, reviewedAt: true },
    orderBy: { submittedAt: 'desc' },
    take: 50,
  });
  for (const req of decided) {
    items.push({
      type: 'request_decided',
      severity: req.status === 'rejected' ? 'warning' : 'info',
      branchId: req.branchId,
      requestNo: req.requestNo,
      poNo: null,
      itemName: req.status,
      ageHours: req.reviewedAt ? hoursSince(req.reviewedAt) : null,
      expectedDate: null,
    });
  }

  // Daily-reminder proxy for branch users: their critical/out items right now.
  if (!args.isAdmin) {
    const shortage = await getBranchShortage(db, {
      companyId: args.companyId,
      branchId: args.branchId,
      limit: 100,
    });
    for (const item of shortage?.items ?? []) {
      if (item.severity === 'out' || item.severity === 'critical') {
        items.push({
          type: 'low_cover',
          severity: item.severity === 'out' ? 'critical' : 'warning',
          branchId: args.branchId,
          requestNo: item.openRequest?.requestNo ?? null,
          poNo: null,
          itemName: item.nameEn || item.nameAr,
          ageHours: null,
          expectedDate: null,
        });
      }
    }
  }

  const severityRank = { critical: 0, warning: 1, info: 2 } as const;
  items.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);
  return { generatedAt: new Date().toISOString(), items };
}
