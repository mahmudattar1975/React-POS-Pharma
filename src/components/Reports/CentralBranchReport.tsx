import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Chip,
  CircularProgress,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import StorefrontIcon from '@mui/icons-material/Storefront';
import { getBranchSummary } from '../../api/reportApi';
import { getBranches } from '../../api/branchApi';
import { useAuthStore } from '../../store/authStore';
import type { Branch } from '../../types/branch';
import type { BranchReport } from '../../types/report';
import { formatMoney, formatQty } from '../../utils/format';
import { T, useT } from '../../i18n';

// Phase 5.3 (Governance §14): head-office branch totals from SQL. This is deliberately a separate
// block from the local report sections: those describe THIS terminal's browser copy (always
// available, even offline), while this one answers "what did every branch do" and needs the server.
// A cashier only ever sees their own branch because the server pins the scope, not this component.

function isoDay(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

function startOfMonth(): string {
  const now = new Date();
  return isoDay(new Date(now.getFullYear(), now.getMonth(), 1));
}

export default function CentralBranchReport() {
  const tr = useT();
  const isAdmin = useAuthStore((s) => s.session?.isAdmin === true);
  const [from, setFrom] = useState(startOfMonth);
  const [to, setTo] = useState(() => isoDay(new Date()));
  const [branchId, setBranchId] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [report, setReport] = useState<BranchReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    getBranches()
      .then((result) => {
        if (!cancelled) setBranches(result.branches);
      })
      .catch(() => {
        // The branch picker is a convenience; the report itself still works for "all branches".
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react/set-state-in-effect -- starts the spinner before the awaited server read.
    setLoading(true);
    getBranchSummary({ from, to, branchId: branchId || undefined })
      .then((result) => {
        if (cancelled) return;
        setReport(result);
        setError(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setReport(null);
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [from, to, branchId]);

  const totals = report?.totals;

  return (
    <Box component="section" sx={{ mb: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mt: 3, mb: 1 }}>
        <Box
          sx={{
            display: 'grid',
            placeItems: 'center',
            width: 36,
            height: 36,
            borderRadius: 1.5,
            color: '#00695c',
            bgcolor: '#00695c14',
            flex: '0 0 auto',
          }}
        >
          <StorefrontIcon fontSize="small" />
        </Box>
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            <T>Central Branch Report</T>
          </Typography>
          <Typography variant="caption" color="text.secondary">
            <T>Every branch, aggregated from the shared SQL mirror</T>
          </Typography>
        </Box>
      </Box>

      <Paper variant="outlined" sx={{ p: 2 }}>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, alignItems: 'center' }}>
          <TextField
            size="small"
            type="date"
            label={tr('From')}
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          <TextField
            size="small"
            type="date"
            label={tr('To')}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            slotProps={{ inputLabel: { shrink: true } }}
          />
          {isAdmin && (
            <FormControl size="small" sx={{ minWidth: 180 }}>
              <InputLabel id="central-report-branch"><T>Branch</T></InputLabel>
              <Select
                labelId="central-report-branch"
                label={tr('Branch')}
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
              >
                <MenuItem value=""><T>All branches</T></MenuItem>
                {branches.map((branch) => (
                  <MenuItem key={branch.id} value={branch.id}>
                    {branch.code} — {branch.nameEn}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          {loading && <CircularProgress size={22} />}
        </Box>

        {error && (
          <Alert severity="warning" sx={{ mt: 2 }}>
            <T>Could not load the central branch report.</T> {error}
          </Alert>
        )}

        {!error && report && (
          <>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 2, my: 2 }}>
              {[
                { label: tr('Branches'), value: report.branches.length },
                { label: tr('Sales (incl. VAT)'), value: formatMoney(totals?.sales.gross ?? 0) },
                { label: tr('Returns'), value: formatMoney(totals?.returns.refund ?? 0) },
                { label: tr('Purchases (incl. VAT)'), value: formatMoney(totals?.purchases.gross ?? 0) },
                { label: tr('Stock Value'), value: formatMoney(totals?.inventory.stockValue ?? 0) },
              ].map((kpi) => (
                <Paper key={kpi.label} variant="outlined" sx={{ p: 2, flex: '1 1 170px' }}>
                  <Typography variant="caption" color="text.secondary">{kpi.label}</Typography>
                  <Typography variant="h6" sx={{ fontWeight: 700 }}>{kpi.value}</Typography>
                </Paper>
              ))}
            </Box>

            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell><T>Branch</T></TableCell>
                  <TableCell align="right"><T>Sales invoices</T></TableCell>
                  <TableCell align="right"><T>Sales (incl. VAT)</T></TableCell>
                  <TableCell align="right"><T>VAT</T></TableCell>
                  <TableCell align="right"><T>Returns</T></TableCell>
                  <TableCell align="right"><T>Purchases (incl. VAT)</T></TableCell>
                  <TableCell align="right"><T>Receiving units</T></TableCell>
                  <TableCell align="right"><T>Qty on hand</T></TableCell>
                  <TableCell align="right"><T>Stock value</T></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {report.branches.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={9}>
                      <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                        <T>No branch activity in this period.</T>
                      </Typography>
                    </TableCell>
                  </TableRow>
                )}
                {report.branches.map((branch) => (
                  <TableRow key={branch.branchId} hover>
                    <TableCell>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <span>{branch.code}</span>
                        <Typography variant="body2" color="text.secondary">{branch.nameEn}</Typography>
                        {!branch.isActive && <Chip size="small" label={tr('Inactive')} variant="outlined" />}
                      </Box>
                    </TableCell>
                    <TableCell align="right">{formatQty(branch.sales.documents)}</TableCell>
                    <TableCell align="right">{formatMoney(branch.sales.gross)}</TableCell>
                    <TableCell align="right">{formatMoney(branch.sales.vat)}</TableCell>
                    <TableCell align="right">{formatMoney(branch.returns.refund)}</TableCell>
                    <TableCell align="right">{formatMoney(branch.purchases.gross)}</TableCell>
                    <TableCell align="right">{formatQty(branch.receiving.qty)}</TableCell>
                    <TableCell align="right">{formatQty(branch.inventory.qtyOnHand)}</TableCell>
                    <TableCell align="right">{formatMoney(branch.inventory.stockValue)}</TableCell>
                  </TableRow>
                ))}
                {totals && report.branches.length > 0 && (
                  <TableRow sx={{ '& td': { fontWeight: 700 } }}>
                    <TableCell><T>Total</T></TableCell>
                    <TableCell align="right">{formatQty(totals.sales.documents)}</TableCell>
                    <TableCell align="right">{formatMoney(totals.sales.gross)}</TableCell>
                    <TableCell align="right">{formatMoney(totals.sales.vat)}</TableCell>
                    <TableCell align="right">{formatMoney(totals.returns.refund)}</TableCell>
                    <TableCell align="right">{formatMoney(totals.purchases.gross)}</TableCell>
                    <TableCell align="right">{formatQty(totals.receiving.qty)}</TableCell>
                    <TableCell align="right">{formatQty(totals.inventory.qtyOnHand)}</TableCell>
                    <TableCell align="right">{formatMoney(totals.inventory.stockValue)}</TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </>
        )}
      </Paper>
    </Box>
  );
}
