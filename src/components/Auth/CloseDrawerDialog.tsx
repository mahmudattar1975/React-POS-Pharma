import { useEffect, useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button, Alert, Stack, Typography, Divider } from '@mui/material';
import { useShiftStore } from '../../store/shiftStore';
import { useAuthStore } from '../../store/authStore';
import ShiftClosePrintSummary from './ShiftClosePrintSummary';
import type { ShiftCardNetworkTotal, ShiftCloseResult, ShiftPaymentAdjustmentRow } from '../../types/auth';
import { formatMoney } from '../../utils/format';
import { DENOMINATIONS, denominationLinesFromQuantities, denominationTotal as computeDenominationTotal } from '../../utils/denominations';

const PAYMENT_METHOD_LABELS: Record<number, string> = {
  1: 'Cash',
  2: 'Card',
  3: 'Insurance',
  4: 'Points',
  5: 'Other',
};

import { T, useT } from '../../i18n';
export default function CloseDrawerDialog({ onClose }: { onClose: () => void }) {
  const tr = useT();
  const [closingAmount, setClosingAmount] = useState('');
  const [cashMovementAmount, setCashMovementAmount] = useState('');
  const [cashMovementReason, setCashMovementReason] = useState('');
  const [varianceReason, setVarianceReason] = useState('');
  // Preview is keyed by the amount it was computed for, so editing the amount instantly
  // invalidates the stale result (derived during render - no sync setState in the effect).
  const [previewState, setPreviewState] = useState<{ amount: string; result: ShiftCloseResult } | null>(null);
  const [pendingAmount, setPendingAmount] = useState<string | null>(null);
  const [denominationQtys, setDenominationQtys] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const shift = useShiftStore((s) => s.shift);
  const movements = useShiftStore((s) => s.movements);
  const paidIn = useShiftStore((s) => s.paidIn);
  const paidOut = useShiftStore((s) => s.paidOut);
  const close = useShiftStore((s) => s.close);
  const closeSession = useShiftStore((s) => s.closeSession);
  const cashierSummary = useShiftStore((s) => s.cashierSummary);
  const previewClose = useShiftStore((s) => s.previewClose);
  const lastClose = useShiftStore((s) => s.lastClose);
  const cashierName = useAuthStore((s) => s.session?.fullName || s.session?.username || null);
  const clearLastClose = useShiftStore((s) => s.clearLastClose);

  // Live server preview (dotnet-pos recomputes expected cash from posted transactions; the
  // client never computes it). Debounced, stale responses discarded. Advisory only - Close
  // recomputes again server-side and enforces the variance-reason rule there too.
  useEffect(() => {
    const amount = Number(closingAmount);
    if (closingAmount.trim() === '' || !Number.isFinite(amount) || amount < 0) return;
    let cancelled = false;
    const requestedAmount = closingAmount;
    const timer = setTimeout(() => {
      if (cancelled) return;
      setPendingAmount(requestedAmount);
      previewClose(amount)
        .then((result) => {
          if (cancelled) return;
          // Guard against non-ShiftCloseResult bodies (older builds / generic stubs).
          setPreviewState(typeof result?.expectedCash === 'number' ? { amount: requestedAmount, result } : null);
        })
        .catch(() => { if (!cancelled) setPreviewState(null); })
        .finally(() => { if (!cancelled) setPendingAmount(null); });
    }, 400);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [closingAmount, previewClose]);

  // Reference preview: expected cash fetched on open (amount 0) so the cashier sees the
  // system figure BEFORE typing a count - the amount-keyed preview above only runs once
  // something is typed. Display-only; submit still waits for the real preview.
  const [referencePreview, setReferencePreview] = useState<ShiftCloseResult | null>(null);
  useEffect(() => {
    let cancelled = false;
    previewClose(0)
      .then((result) => {
        if (!cancelled && typeof result?.expectedCash === 'number') setReferencePreview(result);
      })
      .catch(() => { /* advisory reference only */ });
    return () => { cancelled = true; };
  }, [previewClose]);

  const preview = previewState?.amount === closingAmount ? previewState.result : null;
  const previewLoading = pendingAmount !== null && pendingAmount === closingAmount;

  const previewVariance = preview?.cashVariance ?? null;
  // The server's own flag is authoritative: a counted amount of 0 (or a slow preview) must
  // not let the dialog submit without a reason - the backend recomputes and rejects with 400.
  const varianceReasonRequired =
    (previewVariance !== null && previewVariance !== 0) || preview?.varianceReasonRequired === true;
  const countedAmountValid = closingAmount.trim() !== '' && Number.isFinite(Number(closingAmount)) && Number(closingAmount) >= 0;
  // Block submit while the preview for the current amount is still in flight (or never ran):
  // submitting against a stale/empty preview is how a reasonless close reached the server.
  const previewPending = countedAmountValid && preview === null;
  const isSharedShift = shift?.shiftType === 2;

  const denominationLines = denominationLinesFromQuantities(denominationQtys);
  const denominationTotal = computeDenominationTotal(denominationLines);
  const countedAmount = Number(closingAmount);
  const denominationMismatch =
    denominationLines.length > 0 &&
    closingAmount.trim() !== '' &&
    Number.isFinite(countedAmount) &&
    Math.abs(denominationTotal - countedAmount) > 0.004;

  async function handlePaid(kind: 'in' | 'out') {
    const amount = Number(cashMovementAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a valid paid in/out amount.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (kind === 'in') await paidIn(amount, cashMovementReason);
      else await paidOut(amount, cashMovementReason);
      setCashMovementAmount('');
      setCashMovementReason('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record cash movement.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClose() {
    const amount = Number(closingAmount);
    if (closingAmount.trim() === '' || !Number.isFinite(amount) || amount < 0) {
      setError('Enter the cash counted in the drawer.');
      return;
    }
    if (previewPending) {
      setError('Calculating expected cash — please wait a moment, then try again.');
      return;
    }
    if (varianceReasonRequired && !varianceReason.trim()) {
      setError('A reason is required when counted cash differs from expected cash.');
      return;
    }
    if (denominationMismatch) {
      setError('Denomination total does not match the counted cash amount.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await close(amount, varianceReason, denominationLines);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close drawer.');
      setSubmitting(false);
    }
  }

  async function handleEndSession() {
    setSubmitting(true);
    setError(null);
    try {
      await closeSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to end your session.');
      setSubmitting(false);
    }
  }

  // After a successful close, show the shift summary (commission earned, cash variance) instead
  // of the amount-entry form, until the cashier acknowledges it.
  if (lastClose) {
    const variance = lastClose.cashVariance ?? 0;
    return (
      <Dialog open fullWidth maxWidth="xs">
        <DialogTitle><T>Shift Closed</T></DialogTitle>
        <DialogContent>
          <Stack spacing={1}>
            <Row label={tr('Total Sales')} value={`${formatMoney(lastClose.totalSales)} SAR`} />
            <Row label={tr('Net Sales')} value={`${formatMoney(lastClose.netSales ?? lastClose.totalSales)} SAR`} />
            <Row label={tr('Subtotal (excl. VAT)')} value={`${formatMoney(lastClose.subTotalExVat ?? 0)} SAR`} />
            <Row label={tr('Total Discounts')} value={`${formatMoney(lastClose.totalDiscounts ?? 0)} SAR`} />
            <Row label={tr('VAT')} value={`${formatMoney(lastClose.totalVat ?? 0)} SAR`} />
            <Row label={tr('Total Returns')} value={`${formatMoney(lastClose.totalReturns)} SAR`} />
            <Row label={tr('Drawer returned')} value={`${formatMoney(lastClose.drawerReturned ?? 0)} SAR`} />
            {(lastClose.paymentsByMethod ?? []).map((p) => (
              <Row
                key={p.method}
                label={`${tr(PAYMENT_METHOD_LABELS[p.method] ?? 'Other')} (${p.txnCount})`}
                value={`${formatMoney(p.amount)} SAR`}
              />
            ))}
            <CardNetworkRows items={lastClose.paymentsByCardNetwork} tr={tr} />
            <AdjustmentRows items={lastClose.adjustments} tr={tr} />
            <Divider />
            <Row label={tr('Paid in')} value={`${formatMoney(lastClose.paidIn ?? 0)} SAR`} />
            <Row label={tr('Paid out')} value={`${formatMoney(lastClose.paidOut ?? 0)} SAR`} />
            <Divider />
            <Row label={tr('Commission Earned')} value={`${formatMoney(lastClose.commissionEarned)} SAR`} bold />
            <Divider />
            <Row label={tr('Expected Cash')} value={`${formatMoney(lastClose.expectedCash)} SAR`} />
            <Row label={tr('Counted Cash')} value={`${formatMoney(lastClose.closingAmount ?? 0)} SAR`} />
            <Row
              label={tr('Cash Variance')}
              value={`${variance >= 0 ? '+' : ''}${formatMoney(variance)} SAR`}
              color={variance === 0 ? 'text.primary' : variance > 0 ? 'success.main' : 'error.main'}
              bold
            />
            {variance !== 0 && (
              <Typography variant="caption" color={variance < 0 ? 'error.main' : 'success.main'}>
                {variance < 0 ? tr('Cash shortage') : tr('Cash overage')}
                {lastClose.varianceReason ? `: ${lastClose.varianceReason}` : ''}
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button variant="outlined" onClick={() => window.print()}>
            <T>Print Closing Report</T>
          </Button>
          <Button
            variant="contained"
            onClick={() => {
              clearLastClose();
              onClose();
            }}
          >
            <T>OK</T>
          </Button>
        </DialogActions>
        <style>{`
          #shift-close-print-area { display: none; }
          @media print {
            body * { visibility: hidden; }
            #shift-close-print-area, #shift-close-print-area * { visibility: visible; }
            #shift-close-print-area { display: block; position: fixed; inset: 8mm; width: auto; padding: 0; margin: 0; overflow: visible; }
            #shift-close-print-area table { page-break-inside: avoid; }
            #shift-close-print-area tr { page-break-inside: avoid; }
          }
        `}</style>
        <div id="shift-close-print-area">
          <ShiftClosePrintSummary
            data={{
              id: lastClose.id,
              openedAt: lastClose.openedAt,
              closedAt: lastClose.closedAt,
              cashierName,
              openingFloat: lastClose.openingFloat,
              paidIn: lastClose.paidIn,
              paidOut: lastClose.paidOut,
              paymentsByMethod: lastClose.paymentsByMethod,
              totalDiscounts: lastClose.totalDiscounts,
              totalReturns: lastClose.totalReturns,
              totalSales: lastClose.totalSales,
              expectedCash: lastClose.expectedCash,
              closingAmount: lastClose.closingAmount,
            }}
          />
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle><T>Close Drawer</T></DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {shift && (
          <Stack spacing={0.25} sx={{ mb: 2 }}>
            <Typography variant="body2" color="text.secondary">
              {tr('Shift')} #{shift.id}
              {isSharedShift
                ? ` · ${tr('Shared terminal drawer')}${shift.terminalCode ? ` · ${tr('Terminal')}: ${shift.terminalCode}` : ''}`
                : ` · ${tr('My own drawer (individual)')}`}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {tr('Opened')} {new Date(shift.openedAt).toLocaleString()} · {tr('Opening Cash')} {formatMoney(shift.openingFloat)} SAR
            </Typography>
          </Stack>
        )}
        {isSharedShift && cashierSummary.length > 0 && (
          <Stack spacing={0.5} sx={{ mb: 2 }}>
            <Typography variant="subtitle2"><T>Cashiers on this terminal</T></Typography>
            {cashierSummary.map((c) => (
              <Typography key={c.cashierId} variant="caption" color="text.secondary">
                {c.cashierName ?? `#${c.cashierId}`} · {c.transactionCount} · {formatMoney(c.totalSales)} SAR · {c.sessionStatus}
              </Typography>
            ))}
          </Stack>
        )}
        <Stack spacing={1.25} sx={{ mb: 2 }}>
          <Typography variant="subtitle2"><T>Cash Movements</T></Typography>
          <TextField
            label={tr('Paid in/out Amount (SAR)')}
            type="number"
            value={cashMovementAmount}
            onChange={(e) => setCashMovementAmount(e.target.value)}
            fullWidth
            disabled={submitting}
            slotProps={{ htmlInput: { min: 0.01, step: 0.01 } }}
          />
          <TextField
            label={tr('Reason (optional)')}
            value={cashMovementReason}
            onChange={(e) => setCashMovementReason(e.target.value)}
            fullWidth
            disabled={submitting}
            slotProps={{ htmlInput: { maxLength: 500 } }}
          />
          <Stack direction="row" spacing={1}>
            <Button variant="outlined" fullWidth disabled={submitting} onClick={() => void handlePaid('in')}>
              <T>Paid in</T>
            </Button>
            <Button variant="outlined" fullWidth disabled={submitting} onClick={() => void handlePaid('out')}>
              <T>Paid out</T>
            </Button>
          </Stack>
          <Typography variant="caption" color="text.secondary">
            <T>Current shift</T>: {tr('Paid in')} {formatMoney(shift?.paidIn ?? 0)} · {tr('Paid out')} {formatMoney(shift?.paidOut ?? 0)}
          </Typography>
          {movements.length > 0 && (
            <Stack spacing={0.25} sx={{ maxHeight: 96, overflowY: 'auto' }}>
              {movements.map((m) => (
                <Typography key={m.id} variant="caption" color="text.secondary">
                  {new Date(m.createdAt).toLocaleTimeString()} · {m.kind === 2 ? tr('Paid out') : tr('Paid in')} {formatMoney(m.amount)} SAR
                  {m.reason ? ` · ${m.reason}` : ''}
                </Typography>
              ))}
            </Stack>
          )}
        </Stack>
        <TextField
          label={tr('Cash Counted (SAR)')}
          type="number"
          value={closingAmount}
          onChange={(e) => setClosingAmount(e.target.value)}
          fullWidth
          autoFocus
          disabled={submitting}
          helperText={preview
            ? `${tr('Expected Cash (system)')}: ${formatMoney(preview.expectedCash)} SAR`
            : referencePreview
              ? `${tr('Expected Cash (system)')}: ${formatMoney(referencePreview.expectedCash)} SAR · ${tr('Cash Sales (system)')}: ${formatMoney(referencePreview.cashSales ?? 0)} SAR`
              : tr('Expected cash appears here after calculation')}
        />
        <Stack spacing={0.75} sx={{ mt: 1.25 }}>
          <Typography variant="subtitle2"><T>Denomination Count (optional)</T></Typography>
          <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
            {DENOMINATIONS.map((denomination) => (
              <TextField
                key={denomination}
                label={`${denomination}`}
                type="number"
                size="small"
                sx={{ width: 76 }}
                value={denominationQtys[denomination] ?? ''}
                onChange={(e) => setDenominationQtys((prev) => ({ ...prev, [denomination]: e.target.value }))}
                disabled={submitting}
                slotProps={{ htmlInput: { min: 0, step: 1, 'aria-label': `${tr('Quantity of')} ${denomination}` } }}
              />
            ))}
          </Stack>
          {denominationLines.length > 0 && (
            <Typography variant="caption" color={denominationMismatch ? 'error.main' : 'text.secondary'}>
              {tr('Denominations total')}: {formatMoney(denominationTotal)} SAR
              {denominationMismatch ? ` · ${tr('Does not match counted cash')}` : ''}
            </Typography>
          )}
        </Stack>
        {preview && (
          <Stack spacing={0.5} sx={{ mt: 1.25, mb: 1.25 }}>
            <Row label={tr('Net Sales')} value={`${formatMoney(preview.netSales ?? preview.totalSales)} SAR`} />
            <Row label={tr('VAT')} value={`${formatMoney(preview.totalVat ?? 0)} SAR`} />
            {(preview.paymentsByMethod ?? []).map((p) => (
              <Row
                key={p.method}
                label={`${tr(PAYMENT_METHOD_LABELS[p.method] ?? 'Other')} (${p.txnCount})`}
                value={`${formatMoney(p.amount)} SAR`}
              />
            ))}
            <CardNetworkRows items={preview.paymentsByCardNetwork} tr={tr} />
            <AdjustmentRows items={preview.adjustments} tr={tr} />
            <Row label={tr('Expected Cash')} value={`${formatMoney(preview.expectedCash)} SAR`} />
            <Row
              label={tr('Cash Variance')}
              value={`${(previewVariance ?? 0) >= 0 ? '+' : ''}${formatMoney(previewVariance ?? 0)} SAR`}
              color={(previewVariance ?? 0) === 0 ? 'text.primary' : (previewVariance ?? 0) > 0 ? 'success.main' : 'error.main'}
              bold
            />
          </Stack>
        )}
        {(previewLoading || previewPending) && !preview && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            <T>Calculating expected cash...</T>
          </Typography>
        )}
        {varianceReasonRequired && (
          <TextField
            label={tr('Variance Reason')}
            value={varianceReason}
            onChange={(e) => setVarianceReason(e.target.value)}
            fullWidth
            required
            multiline
            minRows={2}
            disabled={submitting}
            slotProps={{ htmlInput: { maxLength: 500 } }}
            helperText={tr('Required when counted cash differs from expected cash')}
            sx={{ mt: 1.25 }}
          />
        )}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        {isSharedShift && (
          <Button variant="outlined" onClick={() => void handleEndSession()} disabled={submitting}>
            <T>End my session</T>
          </Button>
        )}
        <Button onClick={onClose} disabled={submitting}><T>Cancel</T></Button>
        <Button
          variant="contained"
          onClick={handleClose}
          disabled={submitting || previewLoading || previewPending || denominationMismatch || (varianceReasonRequired && !varianceReason.trim())}
        >
          {submitting ? tr("Closing...") : tr("Close Drawer")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

const CARD_NETWORK_LABELS: Record<string, string> = {
  mada: 'Mada', visa: 'Visa', mastercard: 'MasterCard', amex: 'American Express', other: 'Other',
};

function networkLabel(network: string | null, tr: (s: string) => string): string {
  return network ? tr(CARD_NETWORK_LABELS[network] ?? network) : tr('Unspecified');
}

// Card settlement split persisted at close: sits under the aggregate Card row so the printed
// report reconciles to what the bank actually settles per network.
function CardNetworkRows({ items, tr }: { items?: ShiftCardNetworkTotal[]; tr: (s: string) => string }) {
  if (!items?.length) return null;
  return (
    <>
      {items.map((n) => (
        <Row
          key={n.network ?? 'unspecified'}
          label={`    ${tr('Card')} · ${networkLabel(n.network, tr)} (${n.txnCount})`}
          value={`${formatMoney(n.amount)} SAR`}
        />
      ))}
    </>
  );
}

function adjustmentMethodText(method: number, network: string | null, tr: (s: string) => string): string {
  const base = tr(PAYMENT_METHOD_LABELS[method] ?? 'Other');
  return method === 2 && network ? `${base} (${networkLabel(network, tr)})` : base;
}

// Corrections applied to this shift's payments. The closing snapshot is never restated, so
// these lines are the reconciliation between the snapshot classification and the live legs.
function AdjustmentRows({ items, tr }: { items?: ShiftPaymentAdjustmentRow[]; tr: (s: string) => string }) {
  if (!items?.length) return null;
  return (
    <>
      {items.map((a) => (
        <Row
          key={a.id}
          label={`${tr('Adjusted')} #${a.paymentId}: ${adjustmentMethodText(a.oldMethod, a.oldCardNetwork, tr)} → ${adjustmentMethodText(a.newMethod, a.newCardNetwork, tr)}`}
          value={`${formatMoney(a.amount)} SAR`}
        />
      ))}
    </>
  );
}

function Row({ label, value, bold, color }: { label: string; value: string; bold?: boolean; color?: string }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Typography variant="body2" sx={{ fontWeight: bold ? 700 : 400 }} color={color}>{value}</Typography>
    </Stack>
  );
}
