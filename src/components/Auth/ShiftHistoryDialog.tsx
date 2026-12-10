import { useCallback, useEffect, useState } from 'react';
import { Dialog, DialogTitle, DialogContent, DialogActions, Button, Alert, Stack, Typography, Divider, List, ListItemButton, ListItemText, CircularProgress } from '@mui/material';
import * as posApi from '../../api/posApi';
import type { Shift, ShiftClosingReport } from '../../types/auth';
import { formatMoney } from '../../utils/format';

import { T, useT } from '../../i18n';

const PAYMENT_METHOD_LABELS: Record<number, string> = {
  1: 'Cash',
  2: 'Card',
  3: 'Insurance',
  4: 'Points',
  5: 'Other',
};

// Own closed shifts + persisted closing report (participants only on the server). Selecting a
// shift loads its immutable close-time snapshot: payments, open/close counts, movement ledger
// and per-cashier summary - the same figures the post-close summary printed, retrievable later.
export default function ShiftHistoryDialog({ onClose }: { onClose: () => void }) {
  const tr = useT();
  const [history, setHistory] = useState<Shift[] | null>(null);
  const [report, setReport] = useState<ShiftClosingReport | null>(null);
  const [loadingReportId, setLoadingReportId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    posApi.getShiftHistory()
      .then((shifts) => { if (!cancelled) setHistory(Array.isArray(shifts) ? shifts : []); })
      .catch((err) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Failed to load shift history.'); });
    return () => { cancelled = true; };
  }, []);

  const openReport = useCallback(async (shiftId: number) => {
    setLoadingReportId(shiftId);
    setError(null);
    try {
      const result = await posApi.getClosingReport(shiftId);
      setReport(result && typeof result === 'object' && 'shift' in result ? result : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load closing report.');
      setReport(null);
    } finally {
      setLoadingReportId(null);
    }
  }, []);

  const shift = report?.shift;
  const variance = shift?.cashVariance ?? null;

  return (
    <Dialog open fullWidth maxWidth="sm" onClose={onClose}>
      <DialogTitle><T>Shift History</T></DialogTitle>
      <DialogContent>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        {!report && (
          <>
            {history === null && !error && (
              <Stack direction="row" sx={{ justifyContent: 'center', py: 3 }}><CircularProgress /></Stack>
            )}
            {history !== null && history.length === 0 && (
              <Typography variant="body2" color="text.secondary"><T>No closed shifts found</T></Typography>
            )}
            {history !== null && history.length > 0 && (
              <List dense disablePadding>
                {history.map((s) => (
                  <ListItemButton
                    key={s.id}
                    onClick={() => void openReport(s.id)}
                    disabled={loadingReportId !== null}
                    aria-label={`${tr('Shift')} #${s.id}`}
                  >
                    <ListItemText
                      primary={`#${s.id} · ${new Date(s.openedAt).toLocaleString()}${s.terminalCode ? ` · ${s.terminalCode}` : ''}`}
                      secondary={
                        `${tr('Expected Cash')} ${formatMoney(s.expectedCash ?? 0)} SAR` +
                        ` · ${tr('Cash Variance')} ${s.cashVariance === null || s.cashVariance === undefined ? '—' : `${s.cashVariance >= 0 ? '+' : ''}${formatMoney(s.cashVariance)}`}`
                      }
                    />
                    {loadingReportId === s.id && <CircularProgress size={18} />}
                  </ListItemButton>
                ))}
              </List>
            )}
          </>
        )}
        {report && shift && (
          <Stack spacing={0.75}>
            <Button size="small" onClick={() => setReport(null)} sx={{ alignSelf: 'flex-start' }}>
              ← <T>Back to history</T>
            </Button>
            <Row label={tr('Shift')} value={`#${shift.id}${shift.terminalCode ? ` · ${shift.terminalCode}` : ''}`} />
            <Row label={tr('Opened')} value={new Date(shift.openedAt).toLocaleString()} />
            <Row label={tr('Closed')} value={shift.closedAt ? new Date(shift.closedAt).toLocaleString() : '—'} />
            <Row label={tr('Opening Cash')} value={`${formatMoney(shift.openingFloat)} SAR`} />
            <Divider />
            <Row label={tr('Total Sales')} value={`${formatMoney(shift.totalSales ?? 0)} SAR`} />
            <Row label={tr('Total Returns')} value={`${formatMoney(shift.totalReturns ?? 0)} SAR`} />
            {(report.payments ?? []).map((p) => (
              <Row
                key={p.method}
                label={`${tr(PAYMENT_METHOD_LABELS[p.method] ?? 'Other')} (${p.txnCount})`}
                value={`${formatMoney(p.amount)} SAR`}
              />
            ))}
            <Divider />
            <Row label={tr('Paid in')} value={`${formatMoney(shift.paidIn ?? 0)} SAR`} />
            <Row label={tr('Paid out')} value={`${formatMoney(shift.paidOut ?? 0)} SAR`} />
            <Divider />
            <Row label={tr('Commission Earned')} value={`${formatMoney(shift.commissionEarned ?? 0)} SAR`} bold />
            <Row label={tr('Expected Cash')} value={`${formatMoney(shift.expectedCash ?? 0)} SAR`} />
            <Row label={tr('Counted Cash')} value={`${formatMoney(shift.closingAmount ?? 0)} SAR`} />
            {variance !== null && (
              <Row
                label={tr('Cash Variance')}
                value={`${variance >= 0 ? '+' : ''}${formatMoney(variance)} SAR`}
                color={variance === 0 ? 'text.primary' : variance > 0 ? 'success.main' : 'error.main'}
                bold
              />
            )}
            {variance !== null && variance !== 0 && (
              <Typography variant="caption" color={variance < 0 ? 'error.main' : 'success.main'}>
                {variance < 0 ? tr('Cash shortage') : tr('Cash overage')}
                {shift.varianceReason ? `: ${shift.varianceReason}` : ''}
              </Typography>
            )}
            {(report.cashierSummary ?? []).length > 0 && (
              <>
                <Divider />
                <Typography variant="subtitle2"><T>Cashiers on this terminal</T></Typography>
                {(report.cashierSummary ?? []).map((c) => (
                  <Typography key={c.cashierId} variant="caption" color="text.secondary">
                    {c.cashierName ?? `#${c.cashierId}`} · {c.transactionCount} · {formatMoney(c.totalSales)} SAR · {c.sessionStatus}
                  </Typography>
                ))}
              </>
            )}
          </Stack>
        )}
      </DialogContent>
      <DialogActions>
        {report && (
          <Button variant="outlined" onClick={() => window.print()}>
            <T>Print Closing Report</T>
          </Button>
        )}
        <Button onClick={onClose}><T>Close</T></Button>
      </DialogActions>
      {report && shift && (
        <>
          <style>{`
            #shift-history-print-area { display: none; }
            @media print {
              body * { visibility: hidden; }
              #shift-history-print-area, #shift-history-print-area * { visibility: visible; }
              #shift-history-print-area { display: block; position: absolute; left: 0; top: 0; width: 100%; padding: 12px; }
            }
          `}</style>
          <div id="shift-history-print-area">
            <Typography variant="h6"><T>Shift Closing Report</T></Typography>
            <Typography variant="body2">
              {tr('Shift')} #{shift.id}
              {shift.terminalCode ? ` · ${tr('Terminal')}: ${shift.terminalCode}` : ''}
              {` · ${new Date(shift.openedAt).toLocaleString()} → ${shift.closedAt ? new Date(shift.closedAt).toLocaleString() : ''}`}
            </Typography>
            <Stack spacing={0.5} sx={{ mt: 1 }}>
              <Row label={tr('Opening Cash')} value={`${formatMoney(shift.openingFloat)} SAR`} />
              <Row label={tr('Total Sales')} value={`${formatMoney(shift.totalSales ?? 0)} SAR`} />
              <Row label={tr('Total Returns')} value={`${formatMoney(shift.totalReturns ?? 0)} SAR`} />
              {(report.payments ?? []).map((p) => (
                <Row key={p.method} label={`${tr(PAYMENT_METHOD_LABELS[p.method] ?? 'Other')} (${p.txnCount})`} value={`${formatMoney(p.amount)} SAR`} />
              ))}
              <Row label={tr('Paid in')} value={`${formatMoney(shift.paidIn ?? 0)} SAR`} />
              <Row label={tr('Paid out')} value={`${formatMoney(shift.paidOut ?? 0)} SAR`} />
              <Row label={tr('Expected Cash')} value={`${formatMoney(shift.expectedCash ?? 0)} SAR`} />
              <Row label={tr('Counted Cash')} value={`${formatMoney(shift.closingAmount ?? 0)} SAR`} />
              {variance !== null && (
                <Row label={tr('Cash Variance')} value={`${variance >= 0 ? '+' : ''}${formatMoney(variance)} SAR`} bold />
              )}
              {variance !== null && variance !== 0 && (
                <Row label={variance < 0 ? tr('Cash shortage') : tr('Cash overage')} value={shift.varianceReason ?? ''} />
              )}
              <Row label={tr('Commission Earned')} value={`${formatMoney(shift.commissionEarned ?? 0)} SAR`} />
            </Stack>
          </div>
        </>
      )}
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
