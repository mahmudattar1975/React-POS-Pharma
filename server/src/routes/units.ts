import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { prisma } from '../db/prisma.js';
import { masterErrorResponse, nextMasterCode, parseMasterId, parseMasterWrite } from './masterHelpers.js';

// Shared unit-of-measure master for every branch. Codes follow Categories' sequential rule
// (UNT-001..); dbo.UnitLegacyCodes keeps old ERP codes such as BUTTL resolvable for free-text items.
// The Item Master stores UnitID on each item while keeping UnitNameEn in items.unit for POS labels.
export const unitsRouter = Router();

const FIELDS = {
  unitId: true,
  unitCode: true,
  nameAr: true,
  nameEn: true,
  isActive: true,
  legacyCodes: { select: { legacyCode: true }, orderBy: { legacyCode: 'asc' } },
} as const;

interface UnitRow {
  unitId: number;
  unitCode: string;
  nameAr: string;
  nameEn: string;
  isActive: boolean;
  legacyCodes: Array<{ legacyCode: string }>;
}

function toUnitDto(row: UnitRow) {
  const { legacyCodes, ...unit } = row;
  return { ...unit, legacyCodes: legacyCodes.map((entry) => entry.legacyCode) };
}

unitsRouter.get('/', async (_req, res) => {
  try {
    const rows = await prisma.unit.findMany({ orderBy: { unitId: 'asc' }, select: FIELDS });
    res.json({ units: rows.map(toUnitDto) });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});

unitsRouter.post('/', requirePermission('masters.units.edit'), async (req, res) => {
  try {
    const input = parseMasterWrite(req.body);
    const codes = await prisma.unit.findMany({ select: { unitCode: true } });
    const code = input.code ?? nextMasterCode(codes.map((row) => row.unitCode), 'UNT-', 3);
    const row = await prisma.unit.create({
      data: {
        unitCode: code,
        nameAr: input.nameAr,
        nameEn: input.nameEn,
        isActive: input.isActive ?? true,
      },
      select: FIELDS,
    });
    res.status(201).json({ unit: toUnitDto(row) });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});

unitsRouter.patch('/:id', requirePermission('masters.units.edit'), async (req, res) => {
  try {
    const id = parseMasterId(req.params.id);
    const input = parseMasterWrite(req.body);
    const row = await prisma.unit.update({
      where: { unitId: id },
      data: {
        nameAr: input.nameAr,
        nameEn: input.nameEn,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: FIELDS,
    });
    res.json({ unit: toUnitDto(row) });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});
