// Record what the insurer reported and paid for one insurance claim.
//
// Same evidence rule as the Wasfaty reconcile dialog: the expected (sale-derived) amount is
// shown next to the inputs and a short-pay/overpay is flagged before confirming. The result
// lands in insuranceClaimsStore - the sale itself is never touched.
import { useState } from 'react';
import {
  Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, InputAdornment, Stack,
  TextField, Typography,
} from '@mui/material';
import type { InsuranceClaimRow } from '../../types/insurance';
import { formatMoney } from '../../utils/format';

import { T, useT } from '../../i18n';
export interface InsuranceReconcileInput {
  reportedAmount: number;
  paidAmount?: number;
  varianceReason?: string;
}

interface Props {
  claim: InsuranceClaimRow;
  busy: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: (input: InsuranceReconcileInput) => void;
}

function amountError(value: string, required: boolean): string | undefined {
  if (value.trim() === '') return required ? 'Enter the reported amount.' : undefined;
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0) return 'Enter 0 or more.';
  return undefined;
}

export default function InsuranceClaimReconcileDialog({ claim, busy, error, onClose, onConfirm }: Props) {
  const tr = useT();
  const [reported, setReported] = useState(String(claim.reportedAmount ?? claim.expectedAmount));
  const [paid, setPaid] = useState(claim.paidAmount === undefined ? '' : String(claim.paidAmount));
  const [reason, setReason] = useState(claim.varianceReason ?? '');

  const reportedError = amountError(reported, true);
  const paidError = amountError(paid, false);
  const paidValue = paid.trim() === '' ? undefined : Number(paid);
  const variance =
    paidValue !== undefined && Math.abs(paidValue - claim.expectedAmount) > 0.01
      ? paidValue - claim.expectedAmount
      : undefined;

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        <T>Reconcile claim</T>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
          {claim.invoiceNo} · {claim.insuranceCompany} · {claim.month} <T>· expected SAR</T> {formatMoney(claim.expectedAmount)}
        </Typography>
      </DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <Stack spacing={2} sx={{ mt: 1 }}>
          <TextField
            label={tr('Reported amount')}
            type="number"
            value={reported}
            onChange={(e) => setReported(e.target.value)}
            error={!!reportedError}
            helperText={reportedError ?? 'What the insurer reported for this claim.'}
            slotProps={{
              htmlInput: { min: 0, step: '0.01' },
              input: { endAdornment: <InputAdornment position="end"><T>SAR</T></InputAdornment> },
            }}
            fullWidth
          />
          <TextField
            label={tr('Paid amount')}
            type="number"
            value={paid}
            onChange={(e) => setPaid(e.target.value)}
            error={!!paidError}
            helperText={paidError ?? 'Leave blank to record the reported amount as paid.'}
            slotProps={{
              htmlInput: { min: 0, step: '0.01' },
              input: { endAdornment: <InputAdornment position="end"><T>SAR</T></InputAdornment> },
            }}
            fullWidth
          />
          {variance !== undefined && (
            <Alert severity="warning">
              <T>Paid is</T> {variance > 0 ? 'above' : 'below'} <T>the expected amount by SAR</T>{' '}
              {formatMoney(Math.abs(variance))}<T>. The claim will be saved as a variance.</T>
            </Alert>
          )}
          <TextField
            label={tr('Variance reason')}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            helperText={tr('Optional, but recorded with the claim when the amounts differ.')}
            fullWidth
          />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose} disabled={busy}><T>Cancel</T></Button>
        <Button
          variant="contained"
          disabled={busy || !!reportedError || !!paidError}
          onClick={() =>
            onConfirm({
              reportedAmount: Number(reported),
              paidAmount: paidValue,
              varianceReason: reason.trim() || undefined,
            })
          }
        >
          {busy ? tr("Saving…") : tr("Save reconciliation")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
