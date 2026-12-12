import { Router } from 'express';
import { requirePermission } from '../auth/middleware.js';
import { prisma } from '../db/prisma.js';
import { masterErrorResponse, nextMasterCode, parseMasterId, parseMasterWrite, MasterInputError } from './masterHelpers.js';
import { bumpCatalogueVersion } from './items.js';

// Scientific Materials master (dbo.ScientificMaterials) + item alternatives lookup.
// Follows the brands master contract: server-generated SCI-#### codes (read-only on edit),
// SQL authoritative, audit columns stamped by the Prisma extension. Items link to materials
// through dbo.ItemScientificMaterials (managed by the item import writer, not here).
export const scientificMaterialsRouter = Router();

const FIELDS = {
  materialId: true,
  materialCode: true,
  nameEn: true,
  nameAr: true,
  description: true,
  isActive: true,
} as const;

function parseDescription(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new MasterInputError('Expected a JSON object.');
  const raw = (body as Record<string, unknown>).description;
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string') throw new MasterInputError('Description must be text.');
  const text = raw.trim();
  if (text.length > 500) throw new MasterInputError('Description must be 500 characters or fewer.');
  return text || null;
}

async function nameTaken(nameEn: string, excludeId?: number): Promise<boolean> {
  const row = await prisma.scientificMaterial.findFirst({
    where: { nameEn: { equals: nameEn }, ...(excludeId !== undefined ? { materialId: { not: excludeId } } : {}) },
    select: { materialId: true },
  });
  return row !== null;
}

scientificMaterialsRouter.get('/', async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const activeOnly = req.query.activeOnly === '1' || req.query.activeOnly === 'true';
    const where = {
      ...(activeOnly ? { isActive: true } : {}),
      ...(q ? {
        OR: [
          { materialCode: { startsWith: q } },
          { nameEn: { contains: q } },
          { nameAr: { contains: q } },
        ],
      } : {}),
    };
    const pageParsed = Number.parseInt(String(req.query.page ?? ''), 10);
    const sizeParsed = Number.parseInt(String(req.query.pageSize ?? ''), 10);
    if (Number.isFinite(pageParsed) && Number.isFinite(sizeParsed)) {
      const page = Math.max(1, pageParsed);
      const pageSize = Math.min(200, Math.max(1, sizeParsed));
      const [rows, total] = await Promise.all([
        prisma.scientificMaterial.findMany({
          where, orderBy: { materialId: 'asc' }, select: FIELDS,
          skip: (page - 1) * pageSize, take: pageSize,
        }),
        prisma.scientificMaterial.count({ where }),
      ]);
      res.json({ materials: rows, total, page, pageSize });
      return;
    }
    const rows = await prisma.scientificMaterial.findMany({
      where, orderBy: { materialId: 'asc' }, select: FIELDS, take: 500,
    });
    res.json({ materials: rows, total: rows.length });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});

scientificMaterialsRouter.post('/', requirePermission('masters.scientificMaterials.edit'), async (req, res) => {
  try {
    const input = parseMasterWrite(req.body);
    const description = parseDescription(req.body);
    if (await nameTaken(input.nameEn)) {
      res.status(409).json({ error: 'A scientific material with this English name already exists.' });
      return;
    }
    const codes = await prisma.scientificMaterial.findMany({ select: { materialCode: true } });
    const code = input.code ?? nextMasterCode(codes.map((row) => row.materialCode), 'SCI-', 4);
    const row = await prisma.scientificMaterial.create({
      data: {
        materialCode: code,
        nameEn: input.nameEn,
        nameAr: input.nameAr,
        description,
        isActive: input.isActive ?? true,
      },
      select: FIELDS,
    });
    await bumpCatalogueVersion();
    res.status(201).json({ material: row });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});

scientificMaterialsRouter.patch('/:id', requirePermission('masters.scientificMaterials.edit'), async (req, res) => {
  try {
    const id = parseMasterId(req.params.id);
    const input = parseMasterWrite(req.body);
    const description = parseDescription(req.body);
    if (await nameTaken(input.nameEn, id)) {
      res.status(409).json({ error: 'A scientific material with this English name already exists.' });
      return;
    }
    const row = await prisma.scientificMaterial.update({
      where: { materialId: id },
      data: {
        nameEn: input.nameEn,
        nameAr: input.nameAr,
        description,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: FIELDS,
    });
    await bumpCatalogueVersion();
    res.json({ material: row });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});

// Alternatives: every item containing this material, with its per-item strength.
// Served by IX_ISM_Material_Item (material-major), ordered for display.
scientificMaterialsRouter.get('/:id/items', async (req, res) => {
  try {
    const id = parseMasterId(req.params.id);
    const material = await prisma.scientificMaterial.findUnique({
      where: { materialId: id }, select: { materialId: true },
    });
    if (!material) {
      res.status(404).json({ error: 'Scientific material not found.' });
      return;
    }
    const links = await prisma.itemScientificMaterial.findMany({
      where: { materialId: id },
      orderBy: [{ sequence: 'asc' }, { item: { nameEn: 'asc' } }],
      select: {
        strengthValue: true,
        strengthUnit: true,
        sequence: true,
        item: {
          select: { id: true, legacyId: true, itemCode: true, barcode: true, nameEn: true, nameAr: true },
        },
      },
    });
    res.json({
      items: links.map((link) => ({
        itemId: Number(link.item.id),
        legacyId: link.item.legacyId,
        itemCode: link.item.itemCode,
        barcode: link.item.barcode,
        nameEn: link.item.nameEn,
        nameAr: link.item.nameAr,
        strengthValue: link.strengthValue?.toNumber() ?? null,
        strengthUnit: link.strengthUnit,
        sequence: link.sequence,
      })),
    });
  } catch (err) {
    masterErrorResponse(res, err);
  }
});
