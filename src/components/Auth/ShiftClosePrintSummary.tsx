import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { formatMoney } from '../../utils/format';
import { T, useI18n, useT } from '../../i18n';
import { useSettingsStore } from '../../store/settingsStore';

// Printed cashier session-closing summary (the Z-report sheet): ONE copy in the app's
// current language - English when the UI is English, Arabic (RTL) when it is Arabic,
// following the i18n language instead of printing both. Shared by the post-close summary
// and Shift History reprints so both always print the identical sheet.
export interface ShiftClosePrintData {
  id: number;
  openedAt: string;
  closedAt: string;
  cashierName?: string | null;
  openingFloat: number;
  paidIn?: number;
  paidOut?: number;
  paymentsByMethod?: Array<{ method: number; amount: number }>;
  totalDiscounts?: number;
  totalReturns?: number;
  totalSales: number;
  expectedCash: number;
  closingAmount: number | null;
}

const METHOD_LABELS: Record<number, string> = {
  1: 'Cash',
  2: 'Bank',
  3: 'Insurance',
  4: 'Points',
  5: 'Other',
};

function dateTimeOf(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString('en-CA'); // yyyy-mm-dd, local time
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${date} ${time}`;
}

export default function ShiftClosePrintSummary({ data }: { data: ShiftClosePrintData }) {
  const tr = useT();
  const { direction } = useI18n();
  const settings = useSettingsStore((s) => s.settings);
  const sessionCode = `POS/${String(data.id).padStart(5, '0')}`;
  const cashier = data.cashierName?.trim() || `#${data.id}`;
  const branch = [settings.branchCode, settings.branchNameEn]
    .filter((v) => typeof v === 'string' && v.trim() !== '')
    .join(' · ') || settings.branchId || '';

  const byMethod = (method: number) =>
    data.paymentsByMethod?.find((p) => p.method === method)?.amount ?? 0;
  const cashTotal = byMethod(1);
  const bankTotal = byMethod(2);
  const insuranceTotal = byMethod(3);
  const otherTotals = (data.paymentsByMethod ?? []).filter((p) => ![1, 2, 3].includes(p.method) && p.amount !== 0);
  const realClosing = data.closingAmount ?? 0;
  const difference = realClosing - data.expectedCash;

  const moneyRows: Array<[string, string]> = [
    [tr('Opening Balance'), formatMoney(data.openingFloat)],
    [tr('Returns'), formatMoney(data.totalReturns ?? 0)],
    [tr('Session Discounts (Amount)'), formatMoney(data.totalDiscounts ?? 0)],
    [tr('Total: Cash (After Returns and Discounts)'), formatMoney(cashTotal)],
    [tr('Total: Bank'), formatMoney(bankTotal)],
    [tr('Total: Insurance'), formatMoney(insuranceTotal)],
    ...otherTotals.map((p): [string, string] => [`${tr('Total')}: ${tr(METHOD_LABELS[p.method] ?? 'Other')}`, formatMoney(p.amount)]),
    [tr('Bank Theoretical Balance'), formatMoney(bankTotal)],
    [tr('Cash Real Closing Balance'), formatMoney(realClosing)],
    [tr('Cash Theoretical Balance'), formatMoney(data.expectedCash)],
    [tr('Cash Difference between Real and Theoretical'), formatMoney(difference)],
    [tr('Total Sales'), formatMoney(data.totalSales)],
  ];

  const cellSx = { border: '1px solid #9aa3ad', py: 0.3, px: 0.8, fontSize: 12, lineHeight: 1.35, color: '#000', bgcolor: '#fff' };
  return (
    <Box
      dir={direction}
      sx={{ width: 440, maxWidth: '100%', mx: 'auto', color: '#000', boxSizing: 'border-box' }}
    >
      <Typography variant="h6" align="center" sx={{ fontWeight: 700 }}>
        <T>Session Closing Summary</T>
      </Typography>
      <Typography variant="h6" align="center" sx={{ fontWeight: 700, mt: 0.25 }}>
        {sessionCode}
      </Typography>

      <Table size="small" sx={{ mt: 1.2, borderCollapse: 'collapse' }}>
        <TableBody>
          {([
            [tr('Opening Date'), dateTimeOf(data.openedAt)],
            [tr('Closing Date'), dateTimeOf(data.closedAt)],
            [tr('Session'), sessionCode],
            [tr('Branch'), branch],
            [tr('Salesperson / Pharmacist'), cashier],
          ] as Array<[string, string]>).map(([label, value]) => (
            <TableRow key={label}>
              <TableCell sx={{ ...cellSx, width: '45%', fontWeight: 600 }}>{label}</TableCell>
              <TableCell sx={cellSx}>{value}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Table size="small" sx={{ mt: 1.2, borderCollapse: 'collapse' }}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ ...cellSx, width: '55%', bgcolor: '#f3ede8' }} />
            <TableCell align="right" sx={{ ...cellSx, fontWeight: 700, bgcolor: '#f3ede8' }}>{tr('System')}</TableCell>
            <TableCell align="right" sx={{ ...cellSx, fontWeight: 700, bgcolor: '#f3ede8' }}>{tr('Actual')}</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {moneyRows.map(([label, value]) => (
            <TableRow key={label}>
              <TableCell sx={cellSx}>{label}</TableCell>
              <TableCell align="right" sx={cellSx}>{value}</TableCell>
              <TableCell sx={cellSx} />
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Typography sx={{ mt: 2, fontSize: 13 }}>
        <T>Cashier Signature</T>{' '}
        <Box component="span" sx={{ borderBottom: '1px solid #000', display: 'inline-block', width: 200, ml: 1 }} />
      </Typography>
    </Box>
  );
}
