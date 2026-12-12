# Scientific Materials (المواد العلمية) — Phase 1 Analysis & Phase 2 Proposed Schema

**Status:** APPROVED & IMPLEMENTED (Phases 3–7) — additive Prisma migration applied to the local dev database only; nothing deployed/pushed. Server build is currently blocked by an unrelated uncommitted edit in `server/src/crypto/csrTemplate.ts` (user WIP, untouched).
**Request:** Add a Scientific Materials (Active Ingredients) master module, a many-to-many
Item ↔ Scientific Material relationship (with per-material Strength), Item Master integration,
and search items by scientific material / material code (pharmacist alternatives lookup).

> Design note from the requester (kept): Scientific Material ≠ Strength ≠ Dosage Form.
> e.g. Material = Paracetamol, Strength = 500 mg, Dosage Form = Tablet. This proposal keeps
> them as three separate concepts (material master / strength on the link / existing item fields).

---

## 1. Discovered architecture (verified in code, not assumed)

One shared SQL Server database (`dbo`) serves three layers:

| Layer | Role in Item Master | Key files |
|---|---|---|
| React/TS frontend (`Pharmacy-App`) | Item Master UI, POS, catalog store (localStorage, per-company keys) | `src/components/Inventory/ItemMasterPage.tsx`, `ItemMasterFormDialog.tsx`, `ItemMastersPage.tsx`, `src/types/catalog.ts`, `src/store/catalogStore.ts` |
| Express + Prisma API (`server/`, :4300) | **Owns item writes** — import writer allocates ids/codes, syncs masters | `server/src/routes/items.ts`, `server/src/items/*`, `server/prisma/schema.prisma` |
| ASP.NET Core (`dotnet-pos`, :5000) | POS/shift/hardware API; **EF mirror entities** of the shared DB (read model) | `Entity/Models/Item.cs`, `Data/AppDbContext.cs`, `Controllers/*`, `Program.cs` |

- dotnet-pos has **no Repository/Service layer**: Controllers use `AppDbContext` directly
  (DTOs are nested records in the controller, e.g. `ShiftController`), DI registers only
  DbContext + `AuditSaveChangesInterceptor` + hardware singletons (`Program.cs:41-66`).
- Express masters follow one template (see Brand below): router + `masterHelpers.ts`
  validation + `requirePermission('masters.<x>.edit')` + explicit Prisma `select` DTOs.
- Audit stamping is automatic in both stacks: Express Prisma extension stamps
  CreatedBy/UpdatedBy (+ Ids) from the request actor (`server/src/db/prisma.ts:8-22`);
  dotnet has `AuditSaveChangesInterceptor`.

## 2. Item Master — discovered facts

- **Table: `dbo.items`** (Prisma `@@map("items")`, `schema.prisma:338-475`;
  dotnet `[Table("items")]`, `Entity/Models/Item.cs:13-17`).
- **Primary key: `id` `Decimal(8,0)`** — numeric row-number allocated by the Express import
  writer (`server/src/routes/items.ts:685-739`). It is *not* named ItemID in SQL.
- Frontend string ids map through **`legacyId` NVARCHAR(100) UNIQUE**; human codes:
  `itemCode` NVARCHAR(50) UNIQUE (`ITM-001…`, server-generated) and legacy ERP `itemNo` Decimal(8,0).
- **No CompanyId/TenantId column on items** — the catalogue is one chain-shared master;
  batches are branch-owned. Masters (Brands, Units, Categories…) are likewise global.
- Existing pharmaceutical fields **already on the item** (do not duplicate; keep untouched):

  | Column (dbo.items) | Frontend | Verdict |
  |---|---|---|
  | `genericName` NVARCHAR(200) | — (in Prisma model; not on frontend `Item`) | Keep legacy text; new module supersedes it relationally |
  | `activeIngredient` NVARCHAR(200) | `Item.scientificName` (`types/catalog.ts:98`, form field `ItemMasterFormDialog.tsx:453-456`) | Keep for back-compat/print; junction is additive |
  | `strength` NVARCHAR(50) free text | (SQL only) | Whole-product strength text; per-material strength lives on the junction |
  | `dosageForm`, `routeOfAdministration`, `drugClass`, `atcCode`, `sfdaRegistrationNo` | partially on form | Unchanged — dosage form stays item-level per the design note |

- **Create/Edit/Save workflow (ItemMasterPage.tsx:269-308):** form dialog → `importItems`
  (`POST /api/items/import`, permission `inventory.items.import`) → server import writer
  (validation, id/legacy-id allocation, alias replacement, master sync with snapshot/rollback)
  → returned row adopted into local catalog store. Dialog stays open on server error.
- **Search today:** `GET /api/items` full catalogue (ETag/versioned, raw-SQL read path,
  `items.ts:328-384`) and `GET /api/items/search` paginated server-side search
  (`items.ts:391+`: barcode/itemCode/GTIN/itemNo seeks + name contains, cached per catalogue
  version) and `GET /api/items/by-barcode/:code`. POS search runs over the synced local catalog.
- **Form structure:** `ItemMasterFormDialog` sections (Identification, Names, Classification &
  ordering, Pack ladder, Pricing & tax, Dosage instructions, Regulatory, Stock control,
  Movement totals). The new materials section is proposed after **Names** (near the existing
  free-text `scientificName` field, which stays).

## 3. Existing master conventions (the template to copy — Brand)

- Table `dbo.BrandMaster`: `BrandID Int IDENTITY PK`, `BrandCode NVARCHAR(50) UNIQUE`
  (server-generated `BR-####` via `nextMasterCode`, `masterHelpers.ts:55-63`, never edited),
  `BrandNameEn/Ar NVARCHAR(150)`, `IsActive BIT DEFAULT 1`, FKs `onDelete: NoAction`,
  audit columns `CreatedBy/UpdatedBy NVARCHAR(30)` + `CreatedById/UpdatedById Int`
  (no timestamps on the older masters; newer app tables carry `CreatedAt/UpdatedAt`).
- API: `server/src/routes/brands.ts` — GET list (explicit select), POST/PATCH behind
  `requirePermission('masters.brands.edit')`, codes read-only on edit, 409 on unique conflict.
- Permission codes are seeded in the RBAC migration + `server/src/auth/permissions.ts:30-34`
  (`masters.brands.edit`, `masters.units.edit`, …).
- Frontend: `src/api/brandApi.ts` → `useBrandStore`; masters are managed in
  `ItemMastersPage.tsx` tabs (Categories/Units/Brands/Locations, `MasterKind` union) and
  consumed in the item form as dropdowns with a legacy-id fallback option
  (`ItemMasterFormDialog.tsx:131-147,535-558`).

## 4. Proposed schema (Phase 2 — for approval)

Additive only: two new tables, **no changes to `dbo.items` columns or data**.

```sql
-- Master, following the BrandMaster/Unit/Category conventions (PascalCase dbo master)
CREATE TABLE dbo.ScientificMaterials (
  MaterialID          INT IDENTITY(1,1) NOT NULL PRIMARY KEY,
  MaterialCode        NVARCHAR(50)  NOT NULL,             -- server-generated SCI-####, UNIQUE
  ScientificNameEn    NVARCHAR(150) NOT NULL,
  ScientificNameAr    NVARCHAR(150) NOT NULL,
  Description         NVARCHAR(500) NULL,
  IsActive            BIT           NOT NULL CONSTRAINT DF_ScientificMaterials_IsActive DEFAULT (1),
  CreatedAt           DATETIME2(0)  NOT NULL CONSTRAINT DF_ScientificMaterials_CreatedAt DEFAULT (SYSDATETIME()),
  UpdatedAt           DATETIME2(0)  NULL,
  CreatedBy           NVARCHAR(30)  NULL,                 -- audit convention (auto-stamped)
  UpdatedBy           NVARCHAR(30)  NULL,
  CreatedById         INT           NULL,
  UpdatedById         INT           NULL,
  CONSTRAINT UQ_ScientificMaterials_Code UNIQUE (MaterialCode),
  CONSTRAINT UQ_ScientificMaterials_NameEn UNIQUE (ScientificNameEn)  -- see Decision D3
);
CREATE INDEX IX_ScientificMaterials_NameAr ON dbo.ScientificMaterials (ScientificNameAr);
CREATE INDEX IX_ScientificMaterials_IsActive ON dbo.ScientificMaterials (IsActive);

-- Junction: Item (many) <-> Scientific Material (many), strength per link
CREATE TABLE dbo.ItemScientificMaterials (
  ItemId              DECIMAL(8,0)  NOT NULL,             -- = dbo.items.id (the real PK type)
  MaterialID          INT           NOT NULL,
  StrengthValue       DECIMAL(18,3) NULL,                 -- numeric strength amount (Decision D1)
  StrengthUnit        NVARCHAR(20)  NULL,                 -- mg | mcg | g | % | ...
  Sequence            INT           NOT NULL CONSTRAINT DF_ISM_Sequence DEFAULT (0),
  CreatedAt           DATETIME2(0)  NOT NULL CONSTRAINT DF_ISM_CreatedAt DEFAULT (SYSDATETIME()),
  CreatedBy           NVARCHAR(30)  NULL,
  UpdatedBy           NVARCHAR(30)  NULL,
  CreatedById         INT           NULL,
  UpdatedById         INT           NULL,
  CONSTRAINT PK_ItemScientificMaterials PRIMARY KEY (ItemId, MaterialID),
  CONSTRAINT FK_ISM_Item FOREIGN KEY (ItemId) REFERENCES dbo.items (id) ON DELETE NO ACTION,
  CONSTRAINT FK_ISM_Material FOREIGN KEY (MaterialID) REFERENCES dbo.ScientificMaterials (MaterialID) ON DELETE NO ACTION
);
-- Reverse lookup (material -> its items / alternatives) without scanning the PK:
CREATE INDEX IX_ISM_Material_Item ON dbo.ItemScientificMaterials (MaterialID, ItemId)
  INCLUDE (StrengthValue, StrengthUnit, Sequence);
```

Relationship diagram:

```mermaid
erDiagram
    items ||--o{ ItemScientificMaterials : "item materials"
    ScientificMaterials ||--o{ ItemScientificMaterials : "used by items"
    items {
        decimal id PK "Decimal(8,0)"
        nvarchar legacyId UK
        nvarchar itemCode UK
        nvarchar barcode
        nvarchar activeIngredient "legacy free text - kept"
        nvarchar strength "legacy free text - kept"
    }
    ScientificMaterials {
        int MaterialID PK
        nvarchar MaterialCode UK
        nvarchar ScientificNameEn UK
        nvarchar ScientificNameAr
        bit IsActive
    }
    ItemScientificMaterials {
        decimal ItemId PK FK
        int MaterialID PK FK
        decimal StrengthValue
        nvarchar StrengthUnit
        int Sequence
    }
```

Notes: `ON DELETE NO ACTION` follows every existing master FK in this schema — a material in
use can only be **deactivated** (`IsActive = 0`), never hard-deleted, so history is preserved.
Strength is per material-per-item (Augmentin 1 g → Amoxicillin 875 mg + Clavulanic Acid 125 mg).

## 5. Proposed implementation (Phases 3–6, after approval)

- **DB (Phase 3):** Prisma models `ScientificMaterial` / `ItemScientificMaterial` mirroring the
  DDL above + one additive Prisma migration (CREATE TABLE/INDEX/FK only) + permission seed rows
  (`masters.scientificMaterials.edit`, admin role grant — same pattern as `masters.brands.edit`).
  dotnet-pos: mirror entities `ScientificMaterial.cs` / `ItemScientificMaterial.cs` + DbContext
  config (no new controller initially — dotnet mirrors are read models; its migration is
  model-snapshot-only since the Prisma migration creates the tables).
- **API (Express, owner of item writes):**
  - `GET /api/scientific-materials?q=&activeOnly=` — search by code / EN / AR name (prefix seek
    on code+EN, contains on AR), explicit select DTO, follows `brands.ts` + `masterHelpers`.
  - `POST /` + `PATCH /:id` behind `masters.scientificMaterials.edit`; code server-generated
    (`SCI-####`), read-only on edit; 409 on duplicate name/code.
  - `GET /api/scientific-materials/:id/items` — items containing a material (+ strength) for the
    alternatives lookup (seek on `IX_ISM_Material_Item`).
  - Item links ride the existing item save: optional `scientificMaterials: [{materialId, strengthValue, strengthUnit, sequence}]`
    on the import payload; the writer replaces the item's links inside the same save
    (target: one `prisma.$transaction` for item-row + link replace, matching the pattern already
    used in `purchases.ts`/`receiving.ts`; rollback leaves catalog untouched). Duplicate
    materialIds in one payload → 400.
- **Frontend (Phases 4–5):** `src/types/scientificMaterial.ts`, `src/api/scientificMaterialApi.ts`
  (brandApi pattern), a `MasterKind` tab in `ItemMastersPage` (Add/Edit/Search/Deactivate with the
  existing masters grid), and a **“Scientific Materials / المواد العلمية”** section in
  `ItemMasterFormDialog` (search-select EN/AR, multi-add, strength+unit per row, sequence,
  remove, duplicate prevention, loads existing links on edit). `Item.scientificMaterials?`
  additive optional field — older catalogs load unchanged. EN/AR strings via `translations.ts`.
- **Search (Phase 6):** extend `GET /api/items/search` with `materialId`/`materialCode`
  parameters (junction seek, version-cached like existing branches); POS/Inventory search by
  material name resolves material ids first, then the same seek — no full-catalog transfer.

## 6. Test plan (Phase 7, mapped to the 10 requested cases)

1–2. Master CRUD via API tests (`server/tests` masters pattern) + e2e masters tab.
3–5. Link/unlink via import-writer tests (one-to-many, many-to-one, replacement on re-save).
6. Alternatives: `GET /:id/items` + `/items/search?materialId=` tests (index seek, no scan).
7. Duplicates: same material twice on one item → 400; duplicate master name/code → 409.
8. Rollback: failing link payload inside item save → item row + links unchanged (transaction test).
9. Isolation: materials are chain-global like items/brands (no CompanyId exists to isolate on);
   verify a cashier without `masters.scientificMaterials.edit` gets 403, and branch users see the
   same shared master (Decision D4).
10. Regression: existing item-master/import/search suites unchanged; legacy `activeIngredient`
    text items keep loading/selling untouched.

## 7. Decisions needed before Phase 3

- **D1 Strength representation:** numeric `StrengthValue DECIMAL(18,3)` + `StrengthUnit` (recommended,
  sortable/filterable — “items with ≥500 mg paracetamol”) vs free-text `Strength NVARCHAR(50)`
  matching `items.strength`. Proposal assumes numeric+unit.
- **D2 Status:** `IsActive BIT` (existing master convention, `Status` in UI maps to it) — recommended.
- **D3 Duplicate master prevention:** UNIQUE on `MaterialCode` (server-generated) **and** on
  `ScientificNameEn` (case-insensitive collation). Confirm no legitimate duplicate English names.
- **D4 Scope:** chain-global master (no CompanyId), exactly like items/brands/categories today.
- **D5 Item save channel:** links saved through the existing `/items/import` writer (single save
  dialog flow) vs a separate links endpoint called after save. Proposal: import payload (atomic).
- **D6 Legacy text:** keep `items.activeIngredient` / frontend `scientificName` untouched
  (display/back-compat). Optional later backfill *suggestions* — never auto-rewrite item data.

## 8. Safety

Additive-only DDL, no destructive migrations, no production-data writes during development
(dev/test DB first), no auth changes beyond one new permission code, deploy/push only on request.
