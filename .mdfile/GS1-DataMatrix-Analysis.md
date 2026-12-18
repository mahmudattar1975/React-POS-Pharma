# GS1 DataMatrix — Phase 1 Analysis (existing implementation)

Date: 2026-12-19 · Scope: POS scan path only (no pricing/stock/RSD logic changed)
Task source: `.mdfile/Analyze GS1 DataMatrix.md` · Legacy source: `.mdfile/read_qr_barcode_string.md`

## 1. What exists today

| Piece | Location | Behaviour |
|---|---|---|
| Parser | `src/utils/gs1.ts:45` `parseGs1` | Fixed AIs `01`(14) `11/17/15`(6); variable `10/21/240/30` read to GS (`\x1d`) or end. Day-00 expiry → last day of month. |
| Detection | `src/utils/gs1.ts:41` `looksLikeGs1` | `length > 16 && /^\d{14}/` |
| GTIN helpers | `gs1.ts:86,96` | `normalizeGtin` pads to 14; `gtinCandidates` also offers unpadded GTIN-13 form stored in ItemMaster. |
| POS entry | `src/store/cartStore.ts:292,351` (`scan`, `chooseItem`) | GS1 → GTIN lookup (ERP, then local `findItemsByBarcode` over primary+alias codes) → batch match by AI10, else by AI17 expiry → serial duplicate check (`serialKey(gtin+SN)`) → add line. Expired named batch is reported, not silently FEFO-swapped. |
| Price check | `src/utils/priceCheck.ts:77` | Same parse/lookup, read-only. |
| Scanner input | `src/utils/scannerConfig.ts` | Keyboard-wedge text field; configurable prefix/suffix strip + terminator key. No per-char API calls. |
| DB | ItemMaster `gtin`/`barcode` columns (text), `dbo.ItemBarcodes` aliases (server `items.ts`) | GTIN stored as text — leading zeros preserved. No separate serial table in this repo; serials ride cart/RSD payloads. |

## 2. Legacy PowerBuilder parser (`read_qr_barcode_string`) — bugs found
1. Batch branch (line 99–100) uses `wserial_LEN` instead of `wbatch_LEN` when capping batch length.
2. No-separator variable field longer than 20: `MID(...,20)` then `Right(...)` with `WPOS_COL=0` computes a wrong remaining length.
3. Unknown AI → whole parse returns −1, discarding already-read GTIN/expiry.
4. No AIM `]d2` handling, no GTIN check-digit, no date validity check (e.g. month 13 passes through).
5. Only `01/17/11/21/10`; `15/240/30` unsupported.

## 3. Current TS parser — gaps vs. the task spec
1. **AIM `]d2` not stripped** — `looksLikeGs1(']d201...')` is false, so an AIM-prefixed scan never enters the GS1 path.
2. **No validation surface** — result carries no `isValid`/`error`; invalid dates produce garbage ISO strings (`2027-13-40`); unknown AIs silently truncate.
3. **Variable-length >20 accepted** — AI10/AI21 values longer than the GS1 maximum (20) are returned as-is.
4. **AI11 production date parsed then discarded**; `15` kept (best-before) but undocumented in result.
5. **AI-stripped tolerance is implicit** — `parseGs1` prepends `01` to anything not starting with it; only safe because callers gate on `looksLikeGs1`.

## 4. Decisions (approved scope for Phase 2–3)
- Strip `]d2` in both `looksLikeGs1` and `parseGs1`.
- Add `isValid`, `error`, `productionDate`, `gtinCheckDigitValid` to `ParsedGs1`; keep all existing fields/callers compatible.
- GTIN check digit is **reported, not enforced**: current catalogue seed/test GTINs (e.g. `06281007320014`) fail the GS1 check digit, so rejecting would break existing scans. Flag it; enforcement is a data-cleanup decision for the owner.
- Invalid expiry (non-calendar date) → `expiryDate` omitted + `error` set; GTIN/batch/serial still returned so the sale can match the shelf batch by AI10.
- Variable AI10/AI21 longer than 20 chars → field omitted + `error` set (malformed, must not silently enter inventory).
- Unknown AI → stop, keep fields parsed so far, set `error`.
- No .NET service, no schema change in this phase: the live backend is Express/Prisma (`server/src/routes/items.ts`, GTIN lookup already indexed via barcode/gtin/alias paths); a `Gs1BarcodeParser` service in dotnet-pos is a Phase 4 decision once the parser contract stabilises.

## 5. Risks
- POS is the hot path: parser changes must keep plain EAN/UPC scans byte-identical (gate stays `looksLikeGs1`).
- Removing the implicit `01` prepend is avoided; bare-GTIN tolerance is kept but narrowed to “first 14 chars are digits”.

## 6. Implementation record (Phase 2–3, 2026-12-19)
- `src/utils/gs1.ts`: strip AIM `]d2`; `isValid`/`error`/`productionDate`/`gtinCheckDigitValid` added; calendar-validated YYMMDD (incl. leap years, day-00→month-end); AI10/AI21 >20 chars flagged `batch-too-long`/`serial-too-long` and omitted; unknown/truncated AI flagged, fields already read kept; missing GTIN flagged; bare-GTIN tolerance narrowed to "14 digits + known AI".
- GTIN check digit is reported only (seed GTINs fail it — see §4).
- POS integration already existed (`cartStore.scan/chooseItem`, `priceCheck`); no change needed there beyond the parser. Plain EAN/UPC path unchanged (`looksLikeGs1` gate).
- Tests first: 9 new cases failed before, pass after (`src/utils/gs1.test.ts`, 21 total). `cartExpired` + `scannerConfig` suites pass. One pre-existing `priceCheck` Wasfaty-pricing failure unchanged (present before this work).
- Build passes; lint shows only pre-existing warnings.
- Phase 4 (.NET `IGs1BarcodeParser`) deferred: live backend is Express/Prisma and GTIN lookup already goes through indexed barcode/gtin/alias paths in `server/src/routes/items.ts`; no schema change proposed. Revisit only if dotnet-pos becomes the scan authority.
- Performance: parser is a single O(n) pass over the scan string, invoked once per completed scan (never per keystroke); no SQL/API change, so no logical-reads impact. Live 30k-catalogue POS timing still to be measured on a real terminal.
