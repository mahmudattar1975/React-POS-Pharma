import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { masterErrorResponse } from './masterHelpers.js';

// Shared purchasing party master (dbo.CustVendor): suppliers (TypeFlag 1) and business customers
// (TypeFlag 2) share one table, exactly like the client's Vendor list. SQL is authoritative for the
// list; the browser keeps its persisted copy so the Purchases screen stays usable while offline.
export const vendorsRouter = Router();

vendorsRouter.get('/', async (_req, res) => {
  try {
    const rows = await prisma.vendor.findMany({
      orderBy: { vendorId: 'asc' },
      select: {
        vendorId: true,
        vendorNo: true,
        typeFlag: true,
        nameAr: true,
        nameEn: true,
        phone: true,
        vatNumber: true,
        category: true,
        creditLimit: true,
        settlementDays: true,
        vatType: true,
        glnNo: true,
        bonusDiscountSetNo: true,
        limitationSetNo: true,
        notes: true,
        isActive: true,
        updatedAt: true,
      },
    });
    res.json({ vendors: rows });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});

export default vendorsRouter;
