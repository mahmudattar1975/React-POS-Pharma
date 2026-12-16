import { Box, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import { formatMoney } from '../../utils/format';
import { useT } from '../../i18n';

// Printed cashier session-closing summary (the Z-report sheet), shaped like the legacy
// RATEEL session summary: session/date header block, then a System vs Actual money table
// (Actual left blank for the handwritten count), tender totals, theoretical vs real cash
// balances, and a signature line. Shared by the post-close summary and Shift History reprints
// so both always print the identical sheet.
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
  netSales?: number;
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

function dateOnly(iso: string): string {
  return new Date(iso).toLocaleDateString('en-CA'); // yyyy-mm-dd in local time
}

export default function ShiftClosePrintSummary({ data }: { data: ShiftClosePrintData }) {
  const tr = useT();
  const sessionCode = `POS/${String(data.id).padStart(5, '0')}`;
  const cashier = data.cashierName?.trim() || `#${data.id}`;
  const byMethod = (method: number) =>
    data.paymentsByMethod?.find((p) => p.method === method)?.amount ?? 0;
  const cashTotal = byMethod(1);
  const bankTotal = byMethod(2);
  const otherTotals = (data.paymentsByMethod ?? []).filter((p) => ![1, 2].includes(p.method) && p.amount !== 0);
  const totalDiscounts = data.totalDiscounts ?? 0;
  const discountBase = (data.netSales ?? data.totalSales) + totalDiscounts;
  const discountPercent = discountBase > 0 ? (totalDiscounts / discountBase) * 100 : 0;
  const realClosing = data.closingAmount ?? 0;
  const difference = realClosing - data.expectedCash;

  const moneyRows: Array<[string, string]> = [
    [tr('Opening Balance'), formatMoney(data.openingFloat)],
    [tr('Money In'), formatMoney(data.paidIn ?? 0)],
    [tr('Money Out'), formatMoney(data.paidOut ?? 0)],
    [`${tr('Total')}: ${tr('Cash')}`, formatMoney(cashTotal)],
    [`${tr('Total')}: ${tr('Bank')}`, formatMoney(bankTotal)],
    ...otherTotals.map((p): [string, string] => [`${tr('Total')}: ${tr(METHOD_LABELS[p.method] ?? 'Other')}`, formatMoney(p.amount)]),
    [tr('Total Discounts'), formatMoney(totalDiscounts)],
    [tr('Total Discounts Percent (%)'), `${Number(discountPercent.toFixed(2))}`],
    [tr('Bank Theoretical Balance'), formatMoney(bankTotal)],
    [tr('Cash Real Closing Balance'), formatMoney(realClosing)],
    [tr('Cash Theoretical Balance'), formatMoney(data.expectedCash)],
    [tr('Cash Difference between Real and Theoretical'), formatMoney(difference)],
    [tr('Total Sales'), formatMoney(data.totalSales)],
    [tr('Total Sales + Advance Payments'), formatMoney(data.totalSales)],
  ];

  const cellSx = { border: '1px solid #9aa3ad', py: 0.5, px: 1, fontSize: 13 };
  return (
    <Box sx={{ width: 560, maxWidth: '100%', mx: 'auto', color: '#000' }}>
      <Typography variant="h5" align="center" sx={{ fontWeight: 700 }}>
        {tr('Session Closing Summary')}
      </Typography>
      <Typography variant="h5" align="center" sx={{ fontWeight: 700, mt: 0.5 }}>
        {sessionCode}
      </Typography>

      <Table size="small" sx={{ mt: 2, borderCollapse: 'collapse' }}>
        <TableBody>
          {([
            [tr('Opening Date'), dateOnly(data.openedAt)],
            [tr('Closing Date'), dateOnly(data.closedAt)],
            [tr('Session'), sessionCode],
            [tr('Salesperson'), cashier],
            [tr('Cashier'), cashier],
          ] as Array<[string, string]>).map(([label, value]) => (
            <TableRow key={label}>
              <TableCell sx={{ ...cellSx, width: '45%', fontWeight: 600 }}>{label}</TableCell>
              <TableCell sx={cellSx}>{value}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Table size="small" sx={{ mt: 2, borderCollapse: 'collapse' }}>
        <TableHead>
          <TableRow>
            <TableCell sx={{ ...cellSx, width: '55%' }} />
            <TableCell align="right" sx={{ ...cellSx, fontWeight: 700 }}>{tr('System')}</TableCell>
            <TableCell align="right" sx={{ ...cellSx, fontWeight: 700 }}>{tr('Actual')}</TableCell>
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

      <Typography sx={{ mt: 3, fontSize: 14 }}>{tr('Cashier Signature:')}</Typography>
      <Box sx={{ borderBottom: '1px solid #000', width: 320, height: 34, mt: 0.5 }} />
    </Box>
  );
}
