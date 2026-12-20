// Head Office Accounting: correct a mis-recorded POS payment method on an already-posted
// payment leg. Amounts and invoice totals are read-only everywhere on this screen (the server
// enforces the same - it only ever rewrites pos_payment.Method/CardNetwork and writes an
// immutable audit row). Access is the server-enforced pos.payment.adjust permission; this
// page only renders states, including the 403 the API returns to everyone else.
import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
  TextField, Typography,
} from '@mui/material';
import PaidIcon from '@mui/icons-material/Paid';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import PageHeader from '../common/PageHeader';
import { useT, T } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import { formatMoney } from '../../utils/format';
import { getBranches } from '../../api/branchApi';
import type { Branch } from '../../types/branch';
import {
  CARD_NETWORKS, PAYMENT_METHODS, adjustPaymentMethod, cardNetworkLabel, getAdjustmentHistory,
  getPaymentDetails, paymentMethodLabel, searchPayments,
  type PaymentAdjustmentHistoryRow, type PaymentSearchRow,
} from '../../api/paymentMethodAdjustmentApi';

const STATUS_LABEL: Record<number, string> = {
  1: 'Completed', 2: 'Returned', 3: 'Partially returned', 4: 'Voided',
};

function methodText(row: { method: number; cardNetwork: string | null }, tr: (s: string) => string): string {
  const base = paymentMethodLabel(row.method, tr);
  return row.method === 2 && row.cardNetwork ? `${base} (${cardNetworkLabel(row.cardNetwork)})` : base;
}

function newKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `adj-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

export default function PaymentMethodAdjustmentPage() {
  const tr = useT();
  const session = useAuthStore((s) => s.session);
  const [branches, setBranches] = useState<Branch[]>([]);

  // ---- filters
  const [invoiceNo, setInvoiceNo] = useState('');
  const [paymentId, setPaymentId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [branchId, setBranchId] = useState('');
  const [cashierId, setCashierId] = useState('');
  const [method, setMethod] = useState('');

  const [rows, setRows] = useState<PaymentSearchRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // ---- adjustment dialog
  const [selected, setSelected] = useState<PaymentSearchRow | null>(null);
  const [history, setHistory] = useState<PaymentAdjustmentHistoryRow[]>([]);
  const [newMethod, setNewMethod] = useState(1);
  const [newNetwork, setNewNetwork] = useState('');
  const [reason, setReason] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => newKey());
  const [adjustedAtDisplay, setAdjustedAtDisplay] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  useEffect(() => {
    getBranches().then((r) => setBranches(r.branches ?? [])).catch(() => setBranches([]));
  }, []);

  const runSearch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await searchPayments({
        invoiceNo: invoiceNo || undefined,
        paymentId: paymentId ? Number(paymentId) : undefined,
        dateFrom: dateFrom || undefined,
        dateTo: dateTo || undefined,
        branchId: branchId || undefined,
        cashierId: cashierId ? Number(cashierId) : undefined,
        method: method ? Number(method) : undefined,
      });
      setRows(Array.isArray(result) ? result : []);
    } catch (err) {
      setRows([]);
      setError(err instanceof Error ? err.message : tr('Search failed'));
    } finally {
      setLoading(false);
    }
  }, [invoiceNo, paymentId, dateFrom, dateTo, branchId, cashierId, method, tr]);

  useEffect(() => {
    void runSearch();
    // Initial load only; later searches are explicit (button / Enter in the invoice field).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openAdjust(row: PaymentSearchRow) {
    setSelected(row);
    setHistory([]);
    setNewMethod(1);
    setNewNetwork('');
    setReason('');
    setIdempotencyKey(newKey());
    setAdjustedAtDisplay(new Date().toLocaleString());
    setDialogError(null);
    try {
      const [details, hist] = await Promise.all([
        getPaymentDetails(row.paymentId),
        getAdjustmentHistory(row.paymentId),
      ]);
      setSelected(details);
      setHistory(Array.isArray(hist) ? hist : []);
    } catch (err) {
      setDialogError(err instanceof Error ? err.message : tr('Could not load this payment'));
    }
  }

  const sameAsCurrent = selected != null && newMethod === selected.method
    && (newMethod !== 2 || (newNetwork || null) === (selected.cardNetwork ?? null));
  const canConfirm = !!selected && !sameAsCurrent && reason.trim().length > 0
    && (newMethod !== 2 || !!newNetwork);

  async function confirmAdjust() {
    if (!selected || !canConfirm) return;
    setAdjusting(true);
    setDialogError(null);
    try {
      const result = await adjustPaymentMethod({
        paymentId: selected.paymentId,
        newMethod,
        newCardNetwork: newMethod === 2 ? newNetwork : null,
        reason: reason.trim(),
        idempotencyKey,
      });
      setConfirmOpen(false);
      setSelected(null);
      setSuccess(
        result.duplicate
          ? tr('This adjustment was already recorded. No change was made twice.')
          : `${tr('Payment')} #${result.paymentId} ${tr('adjusted from')} ${paymentMethodLabel(result.oldPaymentMethod, tr)}`
            + `${result.oldCardNetwork ? ` (${cardNetworkLabel(result.oldCardNetwork)})` : ''} ${tr('to')} `
            + `${paymentMethodLabel(result.newPaymentMethod, tr)}${result.newCardNetwork ? ` (${cardNetworkLabel(result.newCardNetwork)})` : ''}`
            + ` · ${tr('Amount unchanged')}: SAR ${formatMoney(result.paymentAmount)}`
            + (result.mirrorUpdated ? ` · ${tr('Mirror sale also updated')}` : ''),
      );
      await runSearch();
    } catch (err) {
      setConfirmOpen(false);
      setDialogError(err instanceof Error ? err.message : tr('Adjustment failed'));
    } finally {
      setAdjusting(false);
    }
  }

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<PaidIcon fontSize="small" />}
        iconColor="#07518A"
        title={<T>Payment Method Adjustment</T>}
        subtitle={<T>Head Office Accounting — correct a mis-recorded tender method. Amounts never change.</T>}
      />

      <Stack spacing={2}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {success && <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>}

        {/* ---- search filters ---- */}
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack spacing={1.5}>
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap' }}>
              <TextField
                label={tr('Invoice Number')} size="small" value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void runSearch(); }}
                sx={{ minWidth: 180 }}
              />
              <TextField
                label={tr('Payment Number')} size="small" type="number" value={paymentId}
                onChange={(e) => setPaymentId(e.target.value)}
                sx={{ width: 160 }}
              />
              <TextField
                label={tr('Invoice Date From')} size="small" type="date" value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
              <TextField
                label={tr('Invoice Date To')} size="small" type="date" value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                slotProps={{ inputLabel: { shrink: true } }}
              />
            </Stack>
            <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'flex-start' }}>
              <TextField
                select label={tr('Branch')} size="small" value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                sx={{ minWidth: 200 }}
              >
                <MenuItem value=""><T>All branches</T></MenuItem>
                {branches.map((b) => (
                  <MenuItem key={b.id} value={b.id}>{b.code} — {b.nameEn}</MenuItem>
                ))}
              </TextField>
              <TextField
                label={tr('Cashier ID')} size="small" type="number" value={cashierId}
                onChange={(e) => setCashierId(e.target.value)}
                sx={{ width: 140 }}
              />
              <TextField
                select label={tr('Original Payment Method')} size="small" value={method}
                onChange={(e) => setMethod(e.target.value)}
                sx={{ minWidth: 190 }}
              >
                <MenuItem value=""><T>All methods</T></MenuItem>
                {PAYMENT_METHODS.map((m) => (
                  <MenuItem key={m.value} value={String(m.value)}>{tr(m.label)}</MenuItem>
                ))}
              </TextField>
              <Button variant="contained" onClick={() => void runSearch()} disabled={loading}>
                <T>Search</T>
              </Button>
            </Stack>
          </Stack>
        </Paper>

        {/* ---- results ---- */}
        <Paper variant="outlined">
          <TableContainer>
            <Table size="small" aria-label={tr('Payments')}>
              <TableHead>
                <TableRow>
                  <TableCell><T>Invoice Number</T></TableCell>
                  <TableCell align="right"><T>Payment Number</T></TableCell>
                  <TableCell><T>Branch</T></TableCell>
                  <TableCell><T>Cashier</T></TableCell>
                  <TableCell align="right"><T>Invoice Amount</T></TableCell>
                  <TableCell align="right"><T>Paid Amount</T></TableCell>
                  <TableCell><T>Original Payment Method</T></TableCell>
                  <TableCell><T>Payment Date</T></TableCell>
                  <TableCell><T>Payment Status</T></TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {rows.map((row) => (
                  <TableRow key={row.paymentId} hover>
                    <TableCell>{row.invoiceNo}</TableCell>
                    <TableCell align="right">{row.paymentId}</TableCell>
                    <TableCell>{row.branchId ?? '—'}</TableCell>
                    <TableCell>{row.cashierName ?? row.cashierId}</TableCell>
                    <TableCell align="right">{formatMoney(row.invoiceAmount)}</TableCell>
                    <TableCell align="right">{formatMoney(row.paidAmount)}</TableCell>
                    <TableCell>
                      {methodText(row, tr)}
                      {row.shiftClosed && (
                        <Chip size="small" color="warning" variant="outlined" sx={{ ms: 1 }} label={tr('Shift closed')} />
                      )}
                    </TableCell>
                    <TableCell>{new Date(row.paymentDate).toLocaleString()}</TableCell>
                    <TableCell>{tr(STATUS_LABEL[row.paymentStatus] ?? 'Completed')}</TableCell>
                    <TableCell align="right">
                      <Button size="small" variant="outlined" onClick={() => void openAdjust(row)}>
                        <T>Adjust</T>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={10} align="center" sx={{ py: 3, color: 'text.secondary' }}>
                      {loading ? tr('Searching…') : tr('No payments match these filters.')}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      </Stack>

      {/* ---- adjustment dialog ---- */}
      <Dialog open={selected != null} onClose={() => setSelected(null)} fullWidth maxWidth="sm">
        <DialogTitle><T>Adjust Payment Method</T></DialogTitle>
        <DialogContent>
          {dialogError && <Alert severity="error" sx={{ mb: 2 }}>{dialogError}</Alert>}
          {selected && (
            <Stack spacing={2}>
              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Original Payment</T></Typography>
                <Stack spacing={0.5} sx={{ mt: 1 }}>
                  <Typography variant="body2"><T>Invoice Number</T>: <strong>{selected.invoiceNo}</strong></Typography>
                  <Typography variant="body2"><T>Payment Number</T>: <strong>{selected.paymentId}</strong></Typography>
                  <Typography variant="body2"><T>Branch</T>: <strong>{selected.branchId ?? '—'}</strong></Typography>
                  <Typography variant="body2"><T>Invoice Total (SAR)</T>: <strong>{formatMoney(selected.invoiceAmount)}</strong></Typography>
                  <Typography variant="body2"><T>Payment Amount (SAR)</T>: <strong>{formatMoney(selected.paidAmount)}</strong></Typography>
                  <Typography variant="body2">
                    <T>Original Payment Method</T>: <strong>{methodText(selected, tr)}</strong>
                  </Typography>
                </Stack>
                {selected.shiftClosed && (
                  <Alert severity="warning" icon={<WarningAmberIcon fontSize="small" />} sx={{ mt: 1.5 }}>
                    <T>The original shift is closed. Its closing snapshot stays unchanged; this correction is recorded in the adjustment history.</T>
                  </Alert>
                )}
              </Box>

              <Divider />

              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Adjustment</T></Typography>
                <Stack spacing={1.5} sx={{ mt: 1 }}>
                  <Stack direction="row" spacing={1.5} sx={{ flexWrap: 'wrap', alignItems: 'center' }}>
                    <Chip label={`${tr('From')}: ${methodText(selected, tr)}`} variant="outlined" />
                    <SwapHorizIcon fontSize="small" color="action" />
                    <Chip
                      label={`${tr('To')}: ${paymentMethodLabel(newMethod, tr)}${newMethod === 2 && newNetwork ? ` (${cardNetworkLabel(newNetwork)})` : ''}`}
                      color="primary"
                    />
                  </Stack>
                  <TextField
                    select label={tr('New Payment Method')} size="small" value={String(newMethod)}
                    onChange={(e) => { setNewMethod(Number(e.target.value)); setIdempotencyKey(newKey()); }}
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <MenuItem key={m.value} value={String(m.value)}>{tr(m.label)}</MenuItem>
                    ))}
                  </TextField>
                  {newMethod === 2 && (
                    <TextField
                      select label={tr('Card Network')} size="small" value={newNetwork}
                      onChange={(e) => { setNewNetwork(e.target.value); setIdempotencyKey(newKey()); }}
                    >
                      {CARD_NETWORKS.map((n) => (
                        <MenuItem key={n.value} value={n.value}>{n.label}</MenuItem>
                      ))}
                    </TextField>
                  )}
                  <TextField
                    label={tr('Adjustment Reason')} size="small" multiline rows={2} required
                    value={reason}
                    onChange={(e) => { setReason(e.target.value); setIdempotencyKey(newKey()); }}
                    helperText={tr('Mandatory — stored permanently with this correction')}
                  />
                  <Typography variant="body2" color="text.secondary">
                    <T>Current User</T>: {session?.fullName ?? '—'} · <T>Adjustment Date and Time</T>: {adjustedAtDisplay}
                  </Typography>
                  {sameAsCurrent && (
                    <Alert severity="info"><T>The new method is the same as the original — choose a different payment method.</T></Alert>
                  )}
                </Stack>
              </Box>

              <Divider />

              <Box>
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Adjustment History</T></Typography>
                {history.length === 0 ? (
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    <T>No adjustments recorded for this payment.</T>
                  </Typography>
                ) : (
                  <Stack spacing={1} sx={{ mt: 1 }}>
                    {history.map((h) => (
                      <Box key={h.adjustmentId}>
                        <Typography variant="body2">
                          <strong>{methodText({ method: h.oldPaymentMethod, cardNetwork: h.oldCardNetwork }, tr)}</strong>
                          {' → '}
                          <strong>{methodText({ method: h.newPaymentMethod, cardNetwork: h.newCardNetwork }, tr)}</strong>
                          {' · '}{new Date(h.adjustedAt).toLocaleString()}
                          {' · '}{h.adjustedByName ?? h.adjustedById}
                          {h.shiftClosed ? ` · ${tr('shift closed')}` : ''}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">{h.adjustmentReason}</Typography>
                      </Box>
                    ))}
                  </Stack>
                )}
              </Box>
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSelected(null)}><T>Cancel</T></Button>
          <Button
            variant="contained" disabled={!canConfirm || adjusting}
            onClick={() => setConfirmOpen(true)}
          >
            <T>Adjust Payment</T>
          </Button>
        </DialogActions>
      </Dialog>

      {/* ---- confirmation ---- */}
      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle><T>Confirm Payment Method Adjustment</T></DialogTitle>
        <DialogContent>
          {selected && (
            <Stack spacing={1}>
              <Typography variant="body2">
                <T>Payment</T> #{selected.paymentId} · SAR {formatMoney(selected.paidAmount)}:{' '}
                <strong>{methodText(selected, tr)}</strong> →{' '}
                <strong>{paymentMethodLabel(newMethod, tr)}{newMethod === 2 && newNetwork ? ` (${cardNetworkLabel(newNetwork)})` : ''}</strong>
              </Typography>
              <Typography variant="body2" color="text.secondary">
                <T>The invoice total, payment amount and customer balance do not change. This correction is recorded permanently with your reason.</T>
              </Typography>
              {selected.shiftClosed && (
                <Alert severity="warning">
                  <T>The original shift is closed — its closing snapshot will not be rewritten.</T>
                </Alert>
              )}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)}><T>Back</T></Button>
          <Button variant="contained" color="warning" disabled={adjusting} onClick={() => void confirmAdjust()}>
            <T>Confirm Adjustment</T>
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
