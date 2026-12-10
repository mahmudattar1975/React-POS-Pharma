## Phase e — Print templates standardization

**Scope.** Standardize `@page` rules and print-only portal pattern across all four print types:
- Receipt (`@page 80mm` measured from `scrollHeight` + `+4mm` slack, display-based hiding)
- Prescription label (`@page ${LABEL_WIDTH_MM}mm` + measured height + `+4mm` slack, portal `#rx-label-print-area`)
- Dosage label (`@page ${LABEL_WIDTH_MM}mm` measured from preview + `+4mm` slack, portal `#dosage-print-root`)
- Barcode label (`@page ${LABEL_WIDTH_MM}mm` + measured height + `+4mm` slack, portal `#barcode-print-root`)

**Standardized portal pattern** (applied in all four):
- `body > * { display: none !important; }` + `body > #<root> { display: block !important; }`
- `@page` with measured height from on-screen preview scrollHeight
- `html, body { margin: 0; padding: 0; min-height: 0; height: auto; overflow: hidden; }`
- `@page margin: 0` (verified: `+4mm` produces 1 page, `+2mm` overflows)

**Verification status:**
- Receipt print: verified 1 page, 80.09×161.88mm (PDF diagnostic)
- Prescription label: verified 1 page (PDF diagnostic)
- Dosage label: verified 1 page, 50.12×17.61mm (PDF diagnostic)
- Barcode label: verified 1 page, 50.12×17.61mm (PDF diagnostic, pending formal addition)

**Not claimed:** actual printer/hardware output, Arabic/RTL physical print.

**Next:** consolidate portal CSS into shared utility; add remaining @page rules for A4 invoices; update test fixtures.