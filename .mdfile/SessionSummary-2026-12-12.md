# Session Summary — 2026-12-12 (Al-Shifa Pharmacy ERP)

Complete record of everything built/fixed in this session across **Pharmacy-App**
(React + Express/Prisma :4300) and **dotnet-pos** (.NET :5000). Both share one SQL Server
database (`MAHMOUD-PC` · `dotnet_pos`). Nothing in this session was pushed to remote.

---

## 1. Cloudways deployment (frontend only)

- App 6830708 is a **WordPress-configured Cloudways app** (PHP/Nginx+Apache/MySQL) — it cannot
  run this Node/.NET/SQL Server stack. Only the built frontend (`dist/`) was uploaded to
  `public_html` of app folder `kvchajzbqe` via SFTP.
- Existing WordPress was backed up first (`~/wordpress-backup-20261210.tar.gz`, 42 MB; the
  read-only `object-cache-pro` plugin folder was moved out of the webroot, not deleted).
- SPA routing on this stack needs two shims now committed in `public/`: `.htaccess` (Apache)
  and `index.php` (Nginx falls back to PHP — serves `index.html`).
- Live URL: `https://wordpress-1696472-6830708.cloudwaysapps.com` — **root `/` may still serve
  the Varnish-cached old WordPress page until “Purge Cache” is clicked in the Cloudways panel**
  (no server-side purge is available to the SSH user; external PURGE is rejected).
- Frontend-only caveat: API calls default to `localhost:4300/:5000`, so backend features
  (shift gate, ZATCA/Wasfaty/RSD, sync) only work where those servers are reachable.
  Set `VITE_ZATCA_SERVER_URL` / `VITE_POS_API_URL` at build time for hosted backends.
- ⚠️ Credentials were pasted in chat during this session — **rotate the SSH master password
  and Redis password on the Cloudways Access Details page.**

## 2. dotnet-pos: EF sentinel warnings (20601) + wwwroot

- `Shift.ShiftType`, `Shift.CashOwnershipModel`, `ShiftCashCountDetail.CountKind` got explicit
  `.HasSentinel((Enum)0)` in `Data/AppDbContext.cs` (enums start at 1; 0 = “use DB default”).
- Created empty `wwwroot/` (StaticFiles warning).
- Regression test `ShiftEnumDefaultSentinelTests` (captures EF logs, asserts no 20601 +
  defaults unchanged). Full suite 133 passed.
- EF model-snapshot sync for the sentinel change is still pending (scaffold was blocked by the
  running app + ef-tools 9 vs EF 10); run `dotnet ef migrations add ConfigureShiftEnumSentinels`
  after stopping the app — expect an empty migration.
- Known unrelated noise: NU1902/NU1903 for `System.Security.Cryptography.Pkcs 9.0.4`.

## 3. POS UI changes

- **Top bar:** Walk-in Customer button narrowed (minWidth 200→168, text cap 148), Wasfaty
  button shrink-wraps its label with a tighter icon gap, both button labels enlarged
  (title 14→16px, subtext 12→13px). `src/components/POS/POSPage.tsx`
- **Price-check mode:** selecting any customer (incl. Walk-in) now **exits** price-check mode
  (label returns to barcode-scan-for-sale; regression test in `e2e/price-check.spec.ts`).
  Before this, mode leaked across customer selection and scans kept price-checking.
- **Wasfaty dialog:** Prescription No. + Look up always on one line at every width, aligned
  to the input box (40px button; `WasfatyCaptureDialog.tsx`). Regression in `e2e/wasfaty.spec.ts`.
- **Cart table:** Item column ended back at original `minWidth:240` after an experiment
  (360/480 + enlarged Qty) was reverted at the owner’s request — cart section is identical to
  the committed original. Qty input back to original 50px/default font.
- **7 sale lines visible:** table `Paper` got `minHeight: 0` (scrolls internally, totals
  pinned), row padding tightened (`py 1.25 → 0.5`, row 61→49px), page gaps/padding compacted.
  Measured: 900px→8 rows, 768px→8, 720px→7 (was 7/5/4).
- **Headers:** sale-table headers aligned to their columns (Actions was the mismatch) with a
  solid primary strip; then the same treatment went **global** via the theme
  (`MuiTableCell` head = `primary.main` + white text, `src/theme.ts`) so all ~70 data tables
  (Reports, Inventory, Purchasing, dialogs…) share it, accent/dark-mode aware, opaque for
  sticky headers.

## 4. Search hang fixed (Item Master list)

Reproduced at 8k items: **1.25–1.7s synchronous block per keystroke** on the Item Master list.
Filter/sort math itself is ~12ms — the block was React re-rendering the whole 50-row MUI
table on the urgent keystroke render. Fixes:
- Item rows extracted into memoized `ItemRows` (urgent renders skip the table; only the
  deferred filter update re-renders it) → keystroke block ~0.2s
- Sort keys precomputed (`itemNo` map + plain string compare; was regex + `localeCompare`
  per comparison)
- Inventory page: `items.find` per batch per keystroke (quadratic) → `itemById` Map
- POS suggestions: precomputed per-item search haystack instead of rebuilding code arrays
  and material lookups per item per key

## 5. Search by ITM item code everywhere

- Item Master list and server `/api/items/search` already matched `itemCode`.
- Now also: POS type-ahead + exact scan (`findItemsByBarcode` also matches itemCode/Item No —
  covers Purchasing/Receiving scan paths too), Inventory page filter, and server
  `/api/items/by-barcode/:code`. Partial codes work in search boxes; exact scan needs the full code.

## 6. Customer Display (full-screen second monitor + pole display)

- New route **`/customer-display`** (outside auth/shift gates) at
  `src/components/POS/CustomerDisplayPage.tsx` with screens in
  `src/components/POS/customer-display/`: `WelcomeScreen`, `TransactionScreen`,
  `PaymentSuccessScreen`, `DisplayLogo`, `customerDisplayConfig.ts`
  (names, 10s success duration, thank-you image path, 1920×1080 reference).
- Shared persisted store `src/store/customerDisplayStore.ts`
  (`welcome | item | payment | thankyou`), synced between POS window and display window via
  localStorage `storage` events. No customer identity data is ever shown.
- **Welcome:** branding + bilingual greeting + date/time. **Transaction:** last scanned item
  (EN/AR), qty × unit price, line total, running total; at payment: TOTAL DUE + invoice total
  (+ Wasfaty coverage). **Thank-you:** approved artwork
  (`public/customer-display-thankyou.png`, the Al-Shifa banner) beside a live summary card
  (invoice no., total, Wasfaty covered, Paid, Change, contact QR from Settings name/address/phone;
  text fallback if the image is missing), Zoom/Fade entrance animation.
- **Trigger discipline:** thank-you fires only inside `completeSale` **after** `recordSale`
  (invoice saved + payment settled), guarded per-invoice against duplicates; payment
  cancel/failure never reaches it. Auto-return to welcome after **10s**; any new transaction
  state cancels the pending timer (`paidAt` reset + effect cleanup).
- Double-click toggles browser fullscreen. Responsive fluid layout (100dvh, clamp type).
- **Pole display (existing 2-line ASCII hardware) upgraded too:** scanning shows item +
  price, payment shows TOTAL DUE, after payment `THANK YOU / PAID SAR …` held 10s with a
  sequence-guarded welcome resend (`src/utils/customerDisplay.ts`).
- PaymentDialog now passes `changeDue` through to `completeSale` (it was previously stripped).

## 7. Scientific Materials module (see `.mdfile/ScientificMaterials.md` for the full analysis)

**Schema (additive only, local dev DB `dotnet_pos`):**
- `dbo.ScientificMaterials` — INT identity PK, unique `MaterialCode` (`SCI-####`, server-generated),
  unique English name, Arabic name, Description, `IsActive`, timestamps + audit columns
- `dbo.ItemScientificMaterials` — composite PK `(ItemId Decimal(8,0) → dbo.items.id, MaterialID)`,
  `StrengthValue Decimal(18,3)` + `StrengthUnit`, `Sequence`, audit columns; reverse index
  `(MaterialID, ItemId) INCLUDE (strength…)`; FKs `NO ACTION` (deactivate, never hard-delete)
- Permission `masters.scientificMaterials.edit` (seeded; ADMIN + INVENTORY_MANAGER granted)
- dotnet-pos: mirror entities + snapshot-only migration (empty Up/Down; Prisma owns the DDL)

**Backend (Express, owner of item writes):**
- `GET /api/scientific-materials` (search code/EN/AR, activeOnly, pagination),
  `POST`/`PATCH` (edit permission, code immutable, 409 on duplicate English name),
  `GET /:id/items` (alternatives lookup)
- Item links ride the existing item save (`scientificMaterials[]` on the import payload):
  validated up front (unknown/duplicate ids rejected before any write), snapshot-replaced in
  the import writer with rollback, catalogue version bumped so terminals resync
- `GET /api/items/:id/scientific-materials` and `/api/items/search?materialId=|materialCode=|materialQ=`

**Frontend:**
- Masters tab in Item Master (add/edit/deactivate/search, description, “View items” alternatives dialog)
- Item form section **Scientific Materials / المواد العلمية**: server search (EN/AR/code),
  multi-add, per-material strength+unit, duplicate guard, loads existing links on edit with a
  still-loading save guard; legacy free-text **Scientific Name field removed** from the form
  (superseded; `Item.scientificName` type kept for legacy rows/list search)
- Add dialog: English name autofocused, code auto-previewed read-only (server assigns)
- Offline resilience (Manufacturers pattern): seed fallback generated from DB
  (`src/utils/scientificMaterialSeeds.ts`, 155 rows), store merge/empty-guard, tab refetch on
  open with visible errors, form search falls back to the local store offline

**Seed data & auto-mapping (dev DB):**
- 155 materials seeded via `server/scripts/seed-scientific-materials.ts` (25 core + 57 common +
  41 cross-checked vs the WHO Essential Medicines list fetched from Wikipedia + 32 retail-brand
  ingredients), codes `SCI-0001…0155`, idempotent
- `server/scripts/map-items-to-scientific-materials.ts` auto-links items by pharmaceutical text,
  commercial/Arabic name containment, salt-form aliases (clavulanate, acetaminophen,
  epinephrine…) and a curated word-boundary brand dictionary (Augmentin, Panadol, Brufen,
  Klavox, Nexium, Concor, Lantus, Mounjaro…) — strengths parsed only when counts line up.
  Result: **699 junction rows** after all passes; remaining ~31k unlinked are mostly cosmetics (25k),
  devices, biologics/vaccines and unknown brands — correctly left for manual linking in the form.
- POS: typing a material name/code in the scan box finds containing items (synced links carry
  denormalized names); cart lines show linked materials with strengths under the item name.

## 8. Pricing flow (purchase → batch → POS → cost write-back)

Owner-confirmed rules implemented:
- **Purchase invoice:** new **Sale Price** label per line. First purchase of an item defaults
  it to the purchase price (auto-mirrors while typing); repeat purchases prefill from the last
  purchase record (last batch sale price, else master price); freely editable before posting.
  Lines table shows Sale Price in entry and posted views.
- **Receiving:** entered sale price becomes the batch’s sale-price override (converted to
  box-level for packed items; weighted-average on batch top-up) and updates the Item Master
  `basePrice`; first-time unpriced items adopt the purchase price. Cost keeps the existing
  weighted card-average. Server receiving mirror stores the override.
- **POS sale:** always prices **from the batch** — sale override → purchase price
  (pack-scaled: per-unit purchase × units-per-box, then derived per level). Item Master price
  is maintained from purchases but no longer consulted at the till. Zero-price items (no
  override and no purchase price) warn at scan: *“has no selling price set…”* instead of
  silently selling at SAR 0.00 (8,109 active items were unpriced in the dev DB — e.g.
  ARKO NEM CRM COCONUT 60*24, batch cost 12.332 / last purchase 19 SAR, now sells at the batch
  purchase price until a proper retail price + VAT rate are set in Item Master).
- **Sale lines** show **Sale Price** and **Cost Price** (batch cost per selling unit) columns.
- **Cost write-back:** completing a sale writes the sold batch’s unit cost into the item’s
  Item Master `costPrice` (latest sale wins), in addition to the existing per-line cost snapshot.

## 9. Operations notes (learned this session)

- Ports: frontend 5173 (Vite), Express mirror **4300** (hosts ZATCA *and* catalogue/materials
  APIs — hence the legacy `VITE_ZATCA_SERVER_URL` name), dotnet-pos **5000** (shift/auth).
- `server/config/branch.json` is read **once at server startup** — changing `branchId`
  (e.g. `cc-br-001` → code `RIY`; `br-ph001` → `PH001`) requires restarting Express.
  The file is gitignored per-terminal.
- JWT lives in `sessionStorage` **per tab** (SEC-11): a new/restored tab has no token until
  re-login, so all :4300 syncs 401 silently (seed-fallback masters mask this; materials now do too).
- Cloudways app (6830708) is frontend-only; purge its cache in the panel after uploads.
- Credentials pasted in chat this session (Cloudways SSH + Redis) should be rotated.

## 10. Commits this session (local `main`, nothing pushed)

Pharmacy-App: `ef6c044` scientific materials module · `28a780b` seeds 155 + auto-map ·
`169e27a` masters-tab refetch · `366c52e` WHO batch · `4c81a05` loading hardening + add-dialog UX ·
`04da266` ITM-code search · `9fe4d86` search-hang fix · `147b716` POS material search + field removal ·
`53f2029` batch pricing flow · `e680394` purchase-price fallback (+ interim style commits by owner).
dotnet-pos: `2d104f0` shift hardening + EF sentinel fix · `4d61ccc` scientific-material mirrors.

## 11. Verification summary

- Unit: pricing/purchasing/item-master/catalog suites green; full suite keeps the same
  51 pre-existing `server/tests` failures throughout (unrelated Prisma-mock issues)
- E2E: scientific-materials, customer-display, pos-itemcode-search, pos-material-search,
  pos-sale, price-check, purchasing — all passing at their last runs
- DB verified directly: 155 materials, 635 junction links, authenticated API returns both
- Perf probes (temp specs, deleted): list keystroke 1.6s → 0.2s; POS Arabic search ~0.35s at 8k

## 12. Open items / next steps

- Push all branches when ready (nothing pushed yet)
- Cloudways: click **Purge Cache** so the root URL stops serving cached WordPress; rotate credentials
- Price the 8,109 zero-price items (Item Master bulk Excel import or per-item) — POS now falls
  back to batch purchase price meanwhile
- dotnet EF snapshot sync for the sentinel fix (stop app → `dotnet ef migrations add`)
- Manually link remaining Drug-category items in the Item Master form (biologics/devices/unknown brands)
