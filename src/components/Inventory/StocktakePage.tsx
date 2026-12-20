// Physical stocktake (الجرد الفعلي): create a session (system quantities frozen), count what
// is physically on the shelf batch by batch, review the variances, then apply them as real
// stock movements. Uncounted batches are never adjusted. Applying is a deliberate, confirmed
// step - reviewing only changes the session status.
import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import InventoryOutlinedIcon from '@mui/icons-material/InventoryOutlined';
import PageHeader from '../common/PageHeader';
import { useStocktakeStore } from '../../store/stocktakeStore';
import { useAuthStore } from '../../store/authStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useBranchBatches } from '../../store/branchSelectors';
import { stocktakeSummary, stocktakeVariances, type StocktakeSession } from '../../types/stocktake';
import { formatMoney, formatQty } from '../../utils/format';

import { T, useT } from '../../i18n';
import { LEGACY_BRANCH_ID } from '../../utils/branchScope';

export default function StocktakePage() {
  const tr = useT();
  const sessions = useStocktakeStore((s) => s.sessions);
  const createSession = useStocktakeStore((s) => s.createSession);
  const setCount = useStocktakeStore((s) => s.setCount);
  const clearCount = useStocktakeStore((s) => s.clearCount);
  const markReviewed = useStocktakeStore((s) => s.markReviewed);
  const applySession = useStocktakeStore((s) => s.applySession);
  const cancelSession = useStocktakeStore((s) => s.cancelSession);
  const currentUser = useAuthStore((s) => s.session?.fullName || s.session?.username || 'Cashier');
  const branchId = useSettingsStore((s) => s.settings.branchId?.trim() || LEGACY_BRANCH_ID);
  const batches = useBranchBatches();

  const [activeId, setActiveId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmApply, setConfirmApply] = useState(false);
  const [draftCounts, setDraftCounts] = useState<Record<string, string>>({});

  const active = sessions.find((s) => s.id === activeId) ?? sessions[0] ?? null;

  const visibleLines = useMemo(() => {
    if (!active) return [];
    const q = filter.trim().toLowerCase();
    return active.lines.filter((l) =>
      !q
      || l.itemNameEn.toLowerCase().includes(q)
      || l.itemNameAr.includes(q)
      || l.batchNo.toLowerCase().includes(q));
  }, [active, filter]);

  const variances = useMemo(() => (active ? stocktakeVariances(active) : []), [active]);
  void variances;
  const summary = active ? stocktakeSummary(active) : null;

  const onHandNow = (batchId: string) => batches.find((b) => b.id === batchId)?.qtyOnHand;

  function startSession() {
    const session = createSession({ branchId, createdBy: currentUser });
    setActiveId(session.id);
    setDraftCounts({});
    setNotice(tr('Stocktake session created') + ` — ${session.id}`);
  }

  function commitCount(batchId: string, raw: string) {
    if (!active || active.status !== 'open') return;
    const value = raw.trim();
    if (value === '') {
      clearCount(active.id, batchId);
      return;
    }
    const qty = Number(value);
    if (!Number.isFinite(qty) || qty < 0) return;
    setCount(active.id, batchId, qty, currentUser);
  }

  function applyNow() {
    if (!active) return;
    const { appliedLines } = applySession(active.id, currentUser);
    setConfirmApply(false);
    setNotice(`${tr('Stocktake applied')} — ${active.id} (${appliedLines} ${tr('adjustment line(s)')})`);
  }

  const statusChip = (s: StocktakeSession) => {
    const color = s.status === 'applied' ? 'success' : s.status === 'cancelled' ? 'default' : 'primary';
    return <Chip size="small" variant="outlined" color={color} label={s.status} />;
  };

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<InventoryOutlinedIcon fontSize="small" />}
        iconColor="#283593"
        title={<T>Physical stocktake</T>}
        subtitle={<T>Count the shelf, review the differences, then apply them as approved stock adjustments — uncounted batches are never touched</T>}
      >
        <Button variant="contained" startIcon={<AddIcon />} onClick={startSession}>
          <T>New stocktake</T>
        </Button>
      </PageHeader>

      {notice && (
        <Alert severity="success" onClose={() => setNotice('')} sx={{ mb: 2 }}>
          {notice}
        </Alert>
      )}

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Paper variant="outlined" sx={{ width: { xs: '100%', md: 280 }, flexShrink: 0 }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell><T>Session</T></TableCell>
                <TableCell><T>Status</T></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {sessions.length === 0 && (
                <TableRow>
                  <TableCell colSpan={2}>
                    <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
                      <T>No stocktake sessions yet.</T>
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
              {sessions.map((s) => (
                <TableRow
                  key={s.id}
                  hover
                  selected={active?.id === s.id}
                  onClick={() => { setActiveId(s.id); setDraftCounts({}); }}
                  sx={{ cursor: 'pointer' }}
                >
                  <TableCell>
                    <Typography variant="body2">{s.id}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {s.createdAt.slice(0, 10)} · {s.createdBy} · {s.lines.length}
                    </Typography>
                  </TableCell>
                  <TableCell>{statusChip(s)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>

        <Box sx={{ flex: 1, minWidth: 0, width: '100%' }}>
          {!active && (
            <Alert severity="info">
              <T>Create a stocktake session to freeze the system quantities and start counting.</T>
            </Alert>
          )}
          {active && summary && (
            <>
              <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mb: 2, alignItems: 'center' }}>
                <Chip size="small" variant="outlined" label={`${summary.countedLines}/${summary.lines} ${tr('counted')}`} />
                <Chip size="small" variant="outlined" color="warning" label={`${summary.varianceLines} ${tr('variance line(s)')}`} />
                <Chip size="small" variant="outlined" label={`${tr('Surplus')} ${formatQty(summary.surplusQty)}`} />
                <Chip size="small" variant="outlined" color="error" label={`${tr('Shortage')} ${formatQty(summary.shortageQty)}`} />
                <Chip size="small" variant="outlined" label={`${tr('Variance value')} ${formatMoney(summary.varianceValue)} SAR`} />
                {statusChip(active)}
                <Box sx={{ flex: 1 }} />
                {active.status === 'open' && (
                  <>
                    <Button size="small" variant="outlined" onClick={() => markReviewed(active.id)}>
                      <T>Mark reviewed</T>
                    </Button>
                    <Button size="small" variant="contained" color="primary" disabled={summary.countedLines === 0} onClick={() => setConfirmApply(true)}>
                      <T>Apply adjustments</T>
                    </Button>
                    <Button size="small" color="error" onClick={() => cancelSession(active.id)}>
                      <T>Cancel session</T>
                    </Button>
                  </>
                )}
              </Stack>

              <TextField
                size="small"
                label={tr('Search item / batch')}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                sx={{ minWidth: 280, mb: 2 }}
              />

              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell><T>Item</T></TableCell>
                      <TableCell><T>Batch</T></TableCell>
                      <TableCell align="right"><T>System qty</T></TableCell>
                      <TableCell align="right"><T>Counted qty</T></TableCell>
                      <TableCell align="right"><T>Variance</T></TableCell>
                      <TableCell align="right"><T>Value</T></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {visibleLines.length === 0 && (
                      <TableRow>
                        <TableCell colSpan={6}>
                          <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                            <T>No batches match this search.</T>
                          </Typography>
                        </TableCell>
                      </TableRow>
                    )}
                    {visibleLines.map((line) => {
                      const variance = line.countedQty === undefined ? undefined : line.countedQty - line.countedSystemQty;
                      const draft = draftCounts[line.batchId];
                      return (
                        <TableRow key={line.batchId} hover>
                          <TableCell>
                            <Typography variant="body2">{line.itemNameEn}</Typography>
                            <Typography variant="caption" color="text.secondary">{line.itemNameAr}</Typography>
                          </TableCell>
                          <TableCell>
                            {line.batchNo}
                            {line.expiryDate && (
                              <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                                {line.expiryDate}
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            {formatQty(line.countedSystemQty)}
                            {onHandNow(line.batchId) !== undefined && onHandNow(line.batchId) !== line.countedSystemQty && (
                              <Typography variant="caption" color="warning.main" sx={{ display: 'block' }}>
                                {tr('now')} {formatQty(onHandNow(line.batchId)!)}
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell align="right">
                            <TextField
                              type="number"
                              size="small"
                              disabled={active.status !== 'open'}
                              placeholder={line.countedQty === undefined ? '—' : String(line.countedQty)}
                              value={draft ?? ''}
                              onChange={(e) => setDraftCounts((d) => ({ ...d, [line.batchId]: e.target.value }))}
                              onBlur={(e) => commitCount(line.batchId, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitCount(line.batchId, (e.target as HTMLInputElement).value);
                              }}
                              slotProps={{ htmlInput: { min: 0, step: 1, style: { width: 90, textAlign: 'right' }, 'aria-label': `${tr('Counted quantity for')} ${line.itemNameEn}` } }}
                            />
                          </TableCell>
                          <TableCell align="right" sx={{ color: variance === undefined ? 'text.secondary' : variance > 0 ? 'success.main' : variance < 0 ? 'error.main' : 'text.secondary', fontWeight: variance ? 700 : 400 }}>
                            {variance === undefined ? '—' : variance > 0 ? `+${formatQty(variance)}` : formatQty(variance)}
                          </TableCell>
                          <TableCell align="right">
                            {variance === undefined || variance === 0
                              ? '—'
                              : formatMoney(Math.abs(variance * line.costPrice))}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            </>
          )}
        </Box>
      </Stack>

      <Dialog open={confirmApply} onClose={() => setConfirmApply(false)} fullWidth maxWidth="sm">
        <DialogTitle><T>Apply stocktake adjustments?</T></DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            {summary && (
              <>
                {summary.varianceLines} {tr('variance line(s)')} · {tr('Surplus')} {formatQty(summary.surplusQty)} ·{' '}
                {tr('Shortage')} {formatQty(summary.shortageQty)} · {tr('Variance value')}{' '}
                {formatMoney(summary.varianceValue)} SAR
              </>
            )}
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
            <T>Surpluses are received into stock and shortages decrement the batches. Uncounted batches are never adjusted. This cannot be undone from here.</T>
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setConfirmApply(false)}><T>Cancel</T></Button>
          <Button variant="contained" color="primary" onClick={applyNow}>
            <T>Apply adjustments</T>
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
