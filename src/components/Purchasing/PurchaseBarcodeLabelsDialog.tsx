// Shelf barcode labels for a posted purchase invoice: one label per received unit by default
// (paid + bonus), each with the item name, its selling price WITH VAT, batch/expiry and a real
// scannable Code128 barcode carrying the FULL stored barcode/GTIN verbatim (owner option C -
// see utils/labelBarcode.ts). The operator picks the die-cut template and can adjust how many
// labels each line prints before sending the run.
//
// Print follows the verified portal pattern of BarcodePrintView/PrescriptionLabelDialog: the
// print area is portaled to <body>, revealed only under `@media print`, and the @page size is
// set to the chosen template so Chromium paginates one label per die-cut.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import type { PurchaseInvoice } from '../../types/purchasing';
import type { Item } from '../../types/catalog';
import { labelBarcode, QUIET_ZONE_MODULES } from '../../utils/labelBarcode';
import { buildPurchaseLabelRows, type PurchaseLabelRow } from '../../utils/purchaseLabels';
import { formatMoney } from '../../utils/format';
import { T, useT } from '../../i18n';

interface LabelTemplate {
  id: string;
  label: string;
  widthMm: number;
  heightMm: number;
}

const LABEL_TEMPLATES: LabelTemplate[] = [
  { id: '50x30', label: '50 × 30 mm', widthMm: 50, heightMm: 30 },
  { id: '50x25', label: '50 × 25 mm', widthMm: 50, heightMm: 25 },
  { id: '58x40', label: '58 × 40 mm', widthMm: 58, heightMm: 40 },
];

// Code 128 bar/space patterns (Wikipedia "Code 128" encoding table): 107 symbols, each six
// digits alternating bar/space widths starting with a bar. Index = symbol value.
const CODE128_PATTERNS = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
] as const;

// Renders the chosen symbol as inline SVG bars. Width is fluid (100% of the label) so the
// SAME rendering appears in the on-screen preview and on paper - the reported bug was a
// fixed-width SVG clipped by the label's overflow hidden, invisible in preview.
function barcodeSvg(value: string, heightMm: number): string | null {
  const barcode = labelBarcode(value);
  if (barcode.format === 'none') return null;
  let rects = '';
  let x = QUIET_ZONE_MODULES;
  const emit = (width: number) => {
    rects += `<rect x="${x}" y="0" width="${width}" height="100%" fill="#000"/>`;
    x += width;
  };
  for (const symbol of barcode.symbols) {
    const pattern = CODE128_PATTERNS[symbol];
    for (let i = 0; i < pattern.length; i += 2) {
      emit(Number(pattern[i]));
      x += Number(pattern[i + 1] ?? 0);
    }
  }
  x += QUIET_ZONE_MODULES; // trailing quiet zone balances the viewBox
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="${heightMm}mm" viewBox="0 0 ${x} 100" preserveAspectRatio="none">${rects}</svg>`;
}

interface Props {
  open: boolean;
  invoice: PurchaseInvoice | null;
  items: Item[];
  onClose: () => void;
  // Item-card entry point: label THIS item with the given default count (its total on-hand
  // in the current branch) instead of an invoice's lines. Invoice mode above is unchanged.
  item?: Item | null;
  defaultQty?: number;
}

export default function PurchaseBarcodeLabelsDialog({ open, invoice, items, onClose, item, defaultQty }: Props) {
  const tr = useT();
  const unlabelledText = tr('No barcode');
  const [templateId, setTemplateId] = useState(LABEL_TEMPLATES[0].id);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({});
  const printAreaRef = useRef<HTMLDivElement>(null);
  const pageSizeStyleRef = useRef<HTMLStyleElement>(null);

  const template = LABEL_TEMPLATES.find((t) => t.id === templateId) ?? LABEL_TEMPLATES[0];

  const rows = useMemo<PurchaseLabelRow[]>(() => {
    if (item) {
      const qty = Math.max(0, Math.floor(defaultQty ?? 0));
      return [{
        lineId: `item-${item.id}`,
        itemNameEn: item.nameEn,
        itemNameAr: item.nameAr,
        barcode: item.barcode,
        inclVatPrice: item.basePrice > 0 ? Math.round(item.basePrice * (1 + item.vatRate) * 100) / 100 : null,
        batchNo: '',
        expiryDate: null,
        qty,
      }];
    }
    if (!invoice) return [];
    const byId = new Map(items.map((i) => [i.id, i]));
    return buildPurchaseLabelRows(
      invoice.lines,
      (line) => byId.get(line.itemId)?.barcode ?? '',
      (line) => byId.get(line.itemId)?.basePrice,
    );
  }, [invoice, items, item, defaultQty]);

  // Re-seed the editable counts whenever a different invoice/item opens (defaults: total
  // received on an invoice, total on-hand on the item card). Seeding only on identity is
  // intentional - rows changing underneath an open dialog must not reset typed counts.
  useEffect(() => {
    if (!open) return;
    if (!invoice && !item) return;
    setQtyByLine(Object.fromEntries(rows.map((row) => [row.lineId, String(row.qty)])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, invoice?.id, item?.id]);

  const printRows = rows.map((row) => ({
    ...row,
    printQty: Math.max(0, Math.floor(Number(qtyByLine[row.lineId] ?? row.qty) || 0)),
  }));
  const totalLabels = printRows.reduce((sum, row) => sum + row.printQty, 0);

  function handlePrint() {
    const styleEl = pageSizeStyleRef.current;
    if (styleEl) {
      styleEl.textContent = `@page { size: ${template.widthMm}mm ${template.heightMm}mm; margin: 0; }`;
    }
    window.print();
  }

  function labelContent(row: PurchaseLabelRow, compact: boolean) {
    const barcode = labelBarcode(row.barcode);
    const svg = barcodeSvg(row.barcode, compact ? 7 : 9);
    return (
      <Box sx={{ textAlign: 'center', width: '100%' }}>
        <Typography sx={{ fontSize: compact ? 9 : 10.5, fontWeight: 700, lineHeight: 1.15 }} noWrap>
          {row.itemNameEn}
        </Typography>
        <Typography sx={{ fontSize: compact ? 8 : 9.5, lineHeight: 1.15 }} noWrap>
          {row.itemNameAr || row.batchNo}
          {row.itemNameAr && row.batchNo ? ` · ${row.batchNo}` : ''}
          {row.expiryDate ? ` · ${row.expiryDate}` : ''}
        </Typography>
        {row.inclVatPrice !== null && (
          <Typography sx={{ fontSize: compact ? 10 : 12, fontWeight: 700, lineHeight: 1.2 }}>
            {formatMoney(row.inclVatPrice)} <T>SAR</T>
          </Typography>
        )}
        {svg ? (
          <Box
            component="span"
            data-barcode-format={barcode.format}
            sx={{ display: 'block', mt: 0.25, width: '100%' }}
            dangerouslySetInnerHTML={{ __html: svg }}
          />
        ) : (
          <Typography sx={{ fontSize: compact ? 9 : 11, color: '#000', lineHeight: 1.2 }}>{row.barcode || '—'}</Typography>
        )}
        {row.barcode && (
          <Typography sx={{ fontSize: compact ? 7.5 : 8.5, lineHeight: 1.1, letterSpacing: 0.5 }}>{barcode.display}</Typography>
        )}
      </Box>
    );
  }

  const printArea = (
    <Box
      id="purchase-labels-print-area"
      sx={{
        display: 'none',
        width: `${template.widthMm}mm`,
        bgcolor: '#fff',
        color: '#000',
        fontFamily: 'monospace',
      }}
    >
      <style ref={pageSizeStyleRef} />
      {printRows.flatMap((row) =>
        Array.from({ length: row.printQty }, (_, i) => (
          <Box
            key={`${row.lineId}-${i}`}
            sx={{
              width: `${template.widthMm}mm`,
              height: `${template.heightMm}mm`,
              p: '1.5mm',
              boxSizing: 'border-box',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
              pageBreakAfter: 'always',
            }}
          >
            <Box sx={{ width: '100%' }}>{labelContent(row, template.heightMm <= 25)}</Box>
          </Box>
        )),
      )}
    </Box>
  );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <style>{`
        @media print {
          body > * { display: none !important; }
          body > #purchase-labels-print-root { display: block !important; }
          #purchase-labels-print-root, #purchase-labels-print-root * { display: revert !important; }
          #purchase-labels-print-root {
            position: absolute; left: 0; top: 0; margin: 0; padding: 0;
            background: #fff; color: #000;
          }
          #purchase-labels-print-area { display: block !important; width: ${template.widthMm}mm; }
          html, body { margin: 0; padding: 0; min-height: 0; height: auto; overflow: hidden; }
        }`}</style>
      {typeof document !== 'undefined' ? createPortal(<div id="purchase-labels-print-root">{printArea}</div>, document.body) : null}

      <DialogTitle>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="h6"><T>Barcode labels</T></Typography>
          {invoice && <ChipLabel text={invoice.invoiceNo} />}
          {item && <ChipLabel text={item.barcode || unlabelledText} />}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          {item ? (
            <T>Defaults to the item&apos;s total quantity on hand in this branch. Adjust the count, pick the die-cut size, then print.</T>
          ) : (
            <T>One label per received unit by default (paid + bonus). Adjust the count per line, pick the die-cut size, then print.</T>
          )}
        </Typography>
      </DialogTitle>
      <DialogContent dividers>
        {(!invoice && !item) || rows.length === 0 ? (
          <Typography color="text.secondary"><T>No lines to label.</T></Typography>
        ) : (
          <Stack spacing={2}>
            <TextField
              select
              label={tr('Label size')}
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              size="small"
              sx={{ maxWidth: 220 }}
            >
              {LABEL_TEMPLATES.map((t) => (
                <MenuItem key={t.id} value={t.id}>{t.label}</MenuItem>
              ))}
            </TextField>

            <Stack spacing={1.25}>
              {rows.map((row) => (
                <Stack key={row.lineId} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                  <Box sx={{ flex: '1 1 200px', minWidth: 0 }}>
                    <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>{row.itemNameEn}</Typography>
                    <Typography variant="caption" color="text.secondary" noWrap>
                      {row.barcode || tr('No barcode')}
                      {row.inclVatPrice !== null ? ` · ${formatMoney(row.inclVatPrice)} SAR` : ''}
                      {row.batchNo ? ` · ${row.batchNo}` : ''}
                      {row.expiryDate ? ` · ${row.expiryDate}` : ''}
                    </Typography>
                  </Box>
                  <TextField
                    label={tr('Labels')}
                    type="number"
                    size="small"
                    value={qtyByLine[row.lineId] ?? String(row.qty)}
                    onChange={(e) => setQtyByLine((prev) => ({ ...prev, [row.lineId]: e.target.value }))}
                    slotProps={{ htmlInput: { min: 0, step: 1, 'aria-label': `${tr('Labels for')} ${row.itemNameEn}` } }}
                    sx={{ width: 110 }}
                  />
                </Stack>
              ))}
            </Stack>

            <Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                {tr('Preview')} — {template.label} · {totalLabels} {tr('labels')}
              </Typography>
              <Box
                ref={printAreaRef}
                sx={{
                  width: `${template.widthMm}mm`,
                  minHeight: `${template.heightMm}mm`,
                  mx: 'auto',
                  p: '1.5mm',
                  bgcolor: '#fff',
                  color: '#000',
                  fontFamily: 'monospace',
                  border: '1px solid',
                  borderColor: 'divider',
                  boxShadow: 1,
                  boxSizing: 'border-box',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Box sx={{ width: '100%' }}>
                  {rows[0] ? labelContent(rows[0], template.heightMm <= 25) : null}
                </Box>
              </Box>
            </Box>
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <Button variant="outlined" onClick={onClose}><T>Cancel</T></Button>
        <Button
          variant="contained"
          startIcon={<PrintIcon />}
          disabled={(!invoice && !item) || totalLabels === 0}
          onClick={handlePrint}
          sx={{ whiteSpace: 'nowrap' }}
        >
          {tr('Print')} {totalLabels} {tr('labels')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function ChipLabel({ text }: { text: string }) {
  return (
    <Box
      component="span"
      sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, px: 0.75, py: 0.25, fontSize: 12, fontWeight: 600 }}
    >
      {text}
    </Box>
  );
}
