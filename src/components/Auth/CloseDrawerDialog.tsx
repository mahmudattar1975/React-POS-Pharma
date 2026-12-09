import { useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button, Alert, Stack, Typography, Divider } from '@mui/material';
import { useShiftStore } from '../../store/shiftStore';
import { formatMoney } from '../../utils/format';

import { T, useT } from '../../i18n';
export default function CloseDrawerDialog({ onClose }: { onClose: () => void }) {
  const tr = useT();
  const [closingAmount, setClosingAmount] = useState('');
  const [cashMovementAmount, setCashMovementAmount] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const shift = useShiftStore((s) => s.shift);
  const paidIn = useShiftStore((s) => s.paidIn);
  const paidOut = useShiftStore((s) => s.paidOut);
  const close = useShiftStore((s) => s.close);
  const lastClose = useShiftStore((s) => s.lastClose);
  const clearLastClose = useShiftStore((s) => s.clearLastClose);

  async function handlePaid(kind: 'in' | 'out') {
    const amount = Number(cashMovementAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setError('Enter a valid paid in/out amount.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (kind === 'in') await paidIn(amount);
      else await paidOut(amount);
      setCashMovementAmount('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to record cash movement.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleClose() {
    const amount = Number(closingAmount);
    if (!Number.isFinite(amount) || amount < 0) {
      setError('Enter the cash counted in the drawer.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await close(amount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to close drawer.');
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
            <Row label={tr('Total Returns')} value={`${formatMoney(lastClose.totalReturns)} SAR`} />
            <Row label={tr('Drawer returned')} value={`${formatMoney(lastClose.drawerReturned ?? 0)} SAR`} />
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
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button
            variant="contained"
            fullWidth
            onClick={() => {
              clearLastClose();
              onClose();
            }}
          >
            <T>OK</T>
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open fullWidth maxWidth="xs" onClose={onClose}>
      <DialogTitle><T>Close Drawer</T></DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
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
        </Stack>
        <TextField
          label={tr('Cash Counted (SAR)')}
          type="number"
          value={closingAmount}
          onChange={(e) => setClosingAmount(e.target.value)}
          fullWidth
          autoFocus
          disabled={submitting}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}><T>Cancel</T></Button>
        <Button variant="contained" onClick={handleClose} disabled={submitting}>
          {submitting ? tr("Closing...") : tr("Close Drawer")}
        </Button>
      </DialogActions>
    </Dialog>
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
