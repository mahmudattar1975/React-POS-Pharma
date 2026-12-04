import { Router } from 'express';
import { prisma } from '../db/prisma.js';
import { masterErrorResponse } from './masterHelpers.js';

// Shared manufacturer / company master (dbo.Manufacturers). SQL is authoritative for the list; the
// browser keeps its persisted copy so the Item Master and the Manufacturers screen stay usable while
// offline (same policy as the Brands / Categories / Units / Locations masters).
export const manufacturersRouter = Router();

manufacturersRouter.get('/', async (_req, res) => {
  try {
    const rows = await prisma.manufacturer.findMany({
      orderBy: { manufacturerId: 'asc' },
      select: {
        manufacturerId: true,
        companyNo: true,
        nameAr: true,
        nameEn: true,
        details: true,
        isActive: true,
        updatedAt: true,
        legacyCodes: { select: { legacyCode: true }, orderBy: { legacyCode: 'asc' } },
      },
    });
    res.json({ manufacturers: rows });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});

export default manufacturersRouter;
