import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Badge, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, FormControlLabel, IconButton, MenuItem, Paper, Stack, Switch, Tab, Table, TableBody,
  TableCell, TableContainer, TableHead, TableRow, Tabs, TextField, Typography,
} from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import DownloadIcon from '@mui/icons-material/Download';
import NotificationsIcon from '@mui/icons-material/Notifications';
import RefreshIcon from '@mui/icons-material/Refresh';
import SendIcon from '@mui/icons-material/Send';
import { T, useT } from '../../i18n';
import { getBranches } from '../../api/branchApi';
import type { Branch } from '../../types/branch';
import {
  approveReplenishmentRequest, confirmAllocation, createPurchaseOrders, getAllocationPreview,
  getConsolidation, getCycleTime, getEffectivePolicy, getFillRate, getNotifications, getPolicies,
  getReplenishmentRequest, getStockouts, getSuggestionAccuracy, getVendorOtif, listHqRequests, listPurchaseOrders,
  receivePurchaseOrder, rejectReplenishmentRequest, sendPurchaseOrder, upsertPolicy,
} from '../../api/replenishmentApi';
import type {
  AllocationPreview, ConsolidationResponse, ConsolidationRow, CycleTimeReport, FillRateRow,
  PolicyDto, PurchaseOrder, ReplenishmentNotification, ReplenishmentPolicyValues,
  ReplenishmentRequest, ReplenishmentRequestStatus, StockoutRow, SuggestionAccuracyRow, VendorOtifRow,
} from '../../types/replenishment';
import { useAuthStore } from '../../store/authStore';
import { masterTabsSx, masterTabSx } from '../common/tabStyles';
import { formatMoney, formatQty } from '../../utils/format';
import { getSyncBranches, getSyncReconciliation, type SyncBranchRow, type SyncReconciliation } from '../../api/syncApi';

const STATUS_COLOR: Record<string, 'warning' | 'success' | 'error' | 'info' | 'default'> = {
  submitted: 'warning',
  approved: 'success',
  partially_approved: 'info',
  rejected: 'error',
  allocated: 'success',
  fulfilled: 'success',
  received: 'success',
  closed: 'default',
  cancelled: 'default',
  draft: 'default',
  sent: 'info',
  confirmed: 'info',
  partially_received: 'warning',
};

function downloadCsv(filename: string, rows: string[][]): void {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`;
  const text = rows.map((row) => row.map(escape).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

// Phase 2 (HQ): the head-office side of replenishment — branch inbox with per-line decisions,
// the consolidation plan pooled across branches, and draft purchase orders grouped by vendor.
// Administrator-only: the server enforces it (requireAdmin) and cost/vendor data only exists here.
export default function HqReplenishmentPage() {
  const tr = useT();
  const isAdmin = useAuthStore((s) => s.session?.isAdmin === true);
  const [tab, setTab] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [branches, setBranches] = useState<Branch[]>([]);

  useEffect(() => {
    getBranches()
      .then((r) => setBranches(r.branches))
      .catch(() => {
        // Branch names are cosmetic here; ids still render if the picker cannot load.
      });
  }, []);

  const branchLabel = useCallback(
    (branchId: string) => {
      const branch = branches.find((b) => b.id === branchId);
      return branch ? `${branch.code} — ${branch.nameEn}` : branchId;
    },
    [branches],
  );

  if (!isAdmin) {
    return (
      <Box sx={{ p: 3 }}>
        <Alert severity="warning">
          <T>Head-office replenishment is restricted to administrators.</T>
        </Alert>
      </Box>
    );
  }

  return (
    <Box sx={{ p: 2, maxWidth: 1400, mx: 'auto' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Typography variant="h5" component="h1">
          <T>Head Office Replenishment</T>
        </Typography>
        <NotificationsBell branchLabel={branchLabel} onError={setError} />
      </Stack>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        <T>Branch requests, the pooled supply plan, and purchase orders</T>
      </Typography>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      {notice && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}

      <Tabs value={tab} onChange={(_, value: number) => setTab(value)} variant="scrollable" allowScrollButtonsMobile sx={masterTabsSx} aria-label={tr('Head office replenishment')}>
        <Tab label={tr('Branch Requests')} sx={masterTabSx} />
        <Tab label={tr('Supply Plan & Orders')} sx={masterTabSx} />
        <Tab label={tr('Distribution & Receiving')} sx={masterTabSx} />
        <Tab label={tr('Policies')} sx={masterTabSx} />
        <Tab label={tr('Reports')} sx={masterTabSx} />
      </Tabs>

      {tab === 0 && (
        <InboxTab
          branchLabel={branchLabel}
          branches={branches}
          onNotice={setNotice}
          onError={setError}
        />
      )}
      {tab === 1 && (
        <PlanTab branchLabel={branchLabel} onNotice={setNotice} onError={setError} />
      )}
      {tab === 2 && (
        <DistributionTab branchLabel={branchLabel} onNotice={setNotice} onError={setError} />
      )}
      {tab === 3 && (
        <PoliciesTab branches={branches} onNotice={setNotice} onError={setError} />
      )}
      {tab === 4 && (
        <ReportsTab branchLabel={branchLabel} onError={setError} />
      )}
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 2 }}>
        {tr('Branch users never see costs or vendors — this data stays on HQ screens only.')}
      </Typography>
    </Box>
  );
}

// ------------------------------------------------------------------ Inbox

function InboxTab({
  branchLabel,
  branches,
  onNotice,
  onError,
}: {
  branchLabel: (id: string) => string;
  branches: Branch[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const tr = useT();
  const [status, setStatus] = useState<ReplenishmentRequestStatus | 'all'>('submitted');
  const [branchId, setBranchId] = useState('');
  const [requests, setRequests] = useState<ReplenishmentRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ReplenishmentRequest | null>(null);
  const [approvedByLine, setApprovedByLine] = useState<Record<number, number>>({});
  const [note, setNote] = useState('');
  const [rejectOpen, setRejectOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRequests(await listHqRequests(status, branchId || undefined));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [status, branchId, onError]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  const openDetail = useCallback(async (id: string) => {
    setSelectedId(id);
    setDetail(null);
    try {
      const request = await getReplenishmentRequest(id);
      setDetail(request);
      const initial: Record<number, number> = {};
      for (const line of request.lines ?? []) initial[line.lineNo] = line.approvedQty ?? line.requestedQty;
      setApprovedByLine(initial);
      setNote('');
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }, [onError]);

  const mutate = useCallback(
    async (action: () => Promise<ReplenishmentRequest>) => {
      setBusy(true);
      try {
        const updated = await action();
        onNotice(`${tr('Request')} ${updated.requestNo} — ${updated.status}`);
        setDetail(updated);
        const initial: Record<number, number> = {};
        for (const line of updated.lines ?? []) initial[line.lineNo] = line.approvedQty ?? line.requestedQty;
        setApprovedByLine(initial);
        await load();
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [load, onError, onNotice, tr],
  );

  const approve = useCallback(() => {
    if (!detail) return;
    void mutate(async () => {
      const outcome = await approveReplenishmentRequest(
        detail.id,
        (detail.lines ?? []).map((line) => ({
          lineId: line.id,
          approvedQty: approvedByLine[line.lineNo] ?? 0,
        })),
        note || null,
        detail.rowVersion,
      );
      return outcome.request;
    });
  }, [approvedByLine, detail, mutate, note]);

  const reject = useCallback(() => {
    if (!detail || !note.trim()) return;
    setRejectOpen(false);
    void mutate(async () => {
      const outcome = await rejectReplenishmentRequest(detail.id, note.trim());
      return outcome.request;
    });
  }, [detail, mutate, note]);

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
        {(['submitted', 'approved', 'partially_approved', 'rejected', 'all'] as Array<ReplenishmentRequestStatus | 'all'>).map(
          (value) => (
            <Chip
              key={value}
              label={value}
              color={status === value ? 'primary' : 'default'}
              variant={status === value ? 'filled' : 'outlined'}
              onClick={() => setStatus(value)}
            />
          ),
        )}
        <TextField
          select
          size="small"
          label={tr('Branch')}
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          sx={{ minWidth: 220 }}
        >
          <MenuItem value="">{tr('All branches')}</MenuItem>
          {branches.map((branch) => (
            <MenuItem key={branch.id} value={branch.id}>
              {branch.code} — {branch.nameEn}
            </MenuItem>
          ))}
        </TextField>
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => void load()} disabled={loading}>
          <T>Refresh</T>
        </Button>
      </Stack>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small" aria-label={tr('Branch requests')}>
          <TableHead>
            <TableRow>
              <TableCell><T>Request No.</T></TableCell>
              <TableCell><T>Branch</T></TableCell>
              <TableCell><T>Priority</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Lines</T></TableCell>
              <TableCell align="right"><T>Units</T></TableCell>
              <TableCell><T>Submitted</T></TableCell>
              <TableCell><T>Requested by</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {requests.map((request) => (
              <TableRow
                key={request.id}
                hover
                selected={selectedId === request.id}
                onClick={() => void openDetail(request.id)}
                sx={{ cursor: 'pointer' }}
              >
                <TableCell>{request.requestNo}</TableCell>
                <TableCell>{branchLabel(request.branchId)}</TableCell>
                <TableCell>
                  <Chip
                    size="small"
                    variant="outlined"
                    color={request.priority === 'critical' ? 'error' : request.priority === 'urgent' ? 'warning' : 'default'}
                    label={request.priority}
                  />
                </TableCell>
                <TableCell>
                  <Chip size="small" variant="outlined" color={STATUS_COLOR[request.status] ?? 'default'} label={request.status} />
                </TableCell>
                <TableCell align="right">{request.lineCount}</TableCell>
                <TableCell align="right">{formatQty(request.totalBaseQty)}</TableCell>
                <TableCell>{new Date(request.submittedAt).toLocaleString()}</TableCell>
                <TableCell>{request.requestedBy}</TableCell>
              </TableRow>
            ))}
            {requests.length === 0 && !loading && (
              <TableRow>
                <TableCell colSpan={8} align="center" sx={{ py: 3 }}>
                  <Typography color="text.secondary">
                    <T>No branch requests for this filter.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      {selectedId && !detail && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
          <CircularProgress />
        </Box>
      )}

      {detail && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {detail.requestNo} — {branchLabel(detail.branchId)}
            </Typography>
            <Chip size="small" variant="outlined" color={STATUS_COLOR[detail.status] ?? 'default'} label={detail.status} />
            {detail.reviewedBy && (
              <Typography variant="caption" color="text.secondary">
                {tr('Reviewed by')} {detail.reviewedBy}
                {detail.reviewedAt ? ` · ${new Date(detail.reviewedAt).toLocaleString()}` : ''}
              </Typography>
            )}
            {detail.reviewNote && (
              <Typography variant="caption" color="text.secondary">
                {detail.reviewNote}
              </Typography>
            )}
          </Stack>

          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell><T>Item</T></TableCell>
                  <TableCell align="right"><T>Requested</T></TableCell>
                  <TableCell align="right"><T>Approved</T></TableCell>
                  <TableCell align="right"><T>Suggested</T></TableCell>
                  <TableCell><T>Snapshot</T></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {(detail.lines ?? []).map((line) => {
                  const editable = detail.status === 'submitted';
                  const approved = approvedByLine[line.lineNo] ?? 0;
                  return (
                    <TableRow key={line.lineNo}>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {line.itemNameAr}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {line.itemNameEn} · {line.orderUnit} × {line.packFactor}
                        </Typography>
                        {line.overrideReason && (
                          <Typography variant="caption" sx={{ display: 'block' }} color="warning.main">
                            {tr('Branch reason')}: {line.overrideReason}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">
                        {formatQty(line.requestedQty)} {line.orderUnit}
                        <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
                          ({formatQty(line.baseQty)})
                        </Typography>
                      </TableCell>
                      <TableCell align="right">
                        {editable ? (
                          <TextField
                            size="small"
                            type="number"
                            value={approved}
                            onChange={(e) =>
                              setApprovedByLine((prev) => ({
                                ...prev,
                                [line.lineNo]: Math.max(0, Math.min(line.requestedQty, Math.floor(Number(e.target.value) || 0))),
                              }))
                            }
                            sx={{ width: 100 }}
                            slotProps={{ htmlInput: { min: 0, max: line.requestedQty, step: 1, 'aria-label': tr('Approved quantity') } }}
                          />
                        ) : (
                          formatQty(line.approvedQty ?? 0)
                        )}
                      </TableCell>
                      <TableCell align="right">{formatQty(line.suggestedQty)}</TableCell>
                      <TableCell>
                        <Typography variant="caption">
                          {tr('Stock')} {formatQty(line.sellableSnapshot)} · {tr('Daily')} {line.avgDailySales} · {tr('Cover')} {line.coverDays}d
                        </Typography>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>

          {detail.status === 'submitted' && (
            <Stack spacing={1} sx={{ mt: 2 }}>
              <TextField
                size="small"
                label={tr('Decision note (optional)')}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <Stack direction="row" spacing={1}>
                <Button variant="contained" startIcon={<CheckIcon />} disabled={busy} onClick={approve}>
                  <T>Approve</T>
                </Button>
                <Button variant="outlined" color="error" disabled={busy} onClick={() => setRejectOpen(true)}>
                  <T>Reject</T>
                </Button>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                <T>Approve less than requested on a line to create a partial approval; the rest stays unfulfilled for the supply plan.</T>
              </Typography>
            </Stack>
          )}
        </Paper>
      )}

      <Dialog open={rejectOpen} onClose={() => setRejectOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          <T>Reject Request</T>
        </DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            multiline
            minRows={2}
            required
            label={tr('Rejection reason')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRejectOpen(false)}>
            <T>Cancel</T>
          </Button>
          <Button color="error" variant="contained" disabled={!note.trim() || busy} onClick={reject}>
            <T>Reject</T>
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

// ------------------------------------------------------------------ Plan & POs

function PlanTab({
  branchLabel,
  onNotice,
  onError,
}: {
  branchLabel: (id: string) => string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const tr = useT();
  const [plan, setPlan] = useState<ConsolidationResponse | null>(null);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [includePending, setIncludePending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [packsByItem, setPacksByItem] = useState<Record<string, number>>({});
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [expectedDate, setExpectedDate] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [freshPlan, freshOrders] = await Promise.all([getConsolidation(includePending), listPurchaseOrders()]);
      setPlan(freshPlan);
      setOrders(freshOrders);
      const packs: Record<string, number> = {};
      const sel: Record<string, boolean> = {};
      for (const row of freshPlan.rows) {
        packs[row.itemRowId] = row.purchasePacks;
        sel[row.itemRowId] = row.purchasePacks > 0 && row.vendorRowId !== null;
      }
      setPacksByItem(packs);
      setSelected(sel);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [includePending, onError]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; rows: ConsolidationRow[] }>();
    for (const row of plan?.rows ?? []) {
      const key = row.vendorRowId !== null ? String(row.vendorRowId) : 'none';
      const label =
        row.vendorRowId !== null
          ? `${row.vendorNameAr ?? row.vendorNameEn ?? ''} (${row.vendorNo ?? row.vendorRowId})`
          : tr('No preferred vendor');
      const group = map.get(key) ?? { key, label, rows: [] };
      group.rows.push(row);
      map.set(key, group);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [plan, tr]);

  const selectedLines = useMemo(
    () =>
      (plan?.rows ?? [])
        .filter((row) => selected[row.itemRowId] && (packsByItem[row.itemRowId] ?? 0) > 0 && row.vendorRowId !== null)
        .map((row) => ({
          itemId: row.itemId,
          itemRowId: row.itemRowId,
          orderedQty: packsByItem[row.itemRowId] ?? 0,
        })),
    [plan, packsByItem, selected],
  );

  const selectedEstTotal = useMemo(
    () =>
      (plan?.rows ?? [])
        .filter((row) => selected[row.itemRowId])
        .reduce((sum, row) => sum + (packsByItem[row.itemRowId] ?? 0) * (row.unitCostEstimate ?? 0), 0),
    [plan, packsByItem, selected],
  );

  const createOrders = useCallback(async () => {
    setCreating(true);
    try {
      const created = await createPurchaseOrders(selectedLines, expectedDate || null);
      onNotice(
        `${tr('Purchase orders created')}: ${created.map((o) => `${o.poNo} (${o.vendorNameEn})`).join(', ')}`,
      );
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  }, [expectedDate, load, onError, onNotice, selectedLines, tr]);

  const sendOrder = useCallback(
    async (id: string) => {
      try {
        await sendPurchaseOrder(id);
        onNotice(tr('Purchase order sent'));
        await load();
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err));
      }
    },
    [load, onNotice, onError, tr],
  );

  const exportOrder = useCallback((order: PurchaseOrder) => {
    downloadCsv(`${order.poNo}.csv`, [
      ['PO', order.poNo, 'Vendor', order.vendorNameEn, order.vendorNo ?? ''],
      ['Status', order.status, 'Order date', order.orderDate, 'Expected', order.expectedDate ?? ''],
      [],
      ['Line', 'Item (EN)', 'Item (AR)', 'Unit', 'Pack factor', 'Ordered (packs)', 'Base qty', 'Unit cost', 'Line total'],
      ...(order.lines ?? []).map((line) => [
        String(line.lineNo),
        line.itemNameEn,
        line.itemNameAr,
        line.orderUnit,
        String(line.packFactor),
        String(line.orderedQty),
        String(line.baseQty),
        String(line.unitCost),
        String(line.lineTotal),
      ]),
      [],
      ['Subtotal', '', '', '', '', '', '', '', String(order.subtotal)],
      ['VAT', '', '', '', '', '', '', '', String(order.vat)],
      ['Total (SAR)', '', '', '', '', '', '', '', String(order.total)],
    ]);
  }, []);

  if (loading && !plan) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <FormControlLabel
          control={<Switch checked={includePending} onChange={(e) => setIncludePending(e.target.checked)} />}
          label={tr('Include pending (not yet approved) demand')}
        />
        <TextField
          type="date"
          size="small"
          label={tr('Expected delivery')}
          slotProps={{ inputLabel: { shrink: true } }}
          value={expectedDate}
          onChange={(e) => setExpectedDate(e.target.value)}
        />
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => void load()} disabled={loading}>
          <T>Refresh</T>
        </Button>
      </Stack>

      {plan && (
        <Alert severity="info">
          {tr('Supply plan for')} {plan.hqBranch.nameEn} ({plan.hqBranch.code}):{' '}
          {tr('Branch demand')} {formatQty(plan.totals.branchDemandUnits)} · {tr('HQ need')}{' '}
          {formatQty(plan.totals.hqNeedUnits)} · {tr('HQ stock')} {formatQty(plan.totals.hqStockUnits)} ·{' '}
          {tr('Inbound')} {formatQty(plan.totals.inboundUnits)} · {tr('To purchase')}{' '}
          {formatQty(plan.totals.purchaseUnits)} ({formatQty(plan.totals.items)} {tr('items')},{' '}
          {plan.totals.vendors} {tr('vendors')}) · {tr('Estimated total')} {formatMoney(plan.totals.estTotal)} SAR
        </Alert>
      )}

      {groups.map((group) => (
        <Paper key={group.key} variant="outlined">
          <Stack
            direction="row"
            spacing={1}
            sx={{ alignItems: 'center', p: 1.5, bgcolor: 'action.hover', flexWrap: 'wrap' }}
          >
            <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
              {group.label}
            </Typography>
            <Chip size="small" label={`${group.rows.length} ${tr('items')}`} variant="outlined" />
            <Typography variant="caption" color="text.secondary">
              {tr('Estimated')} {formatMoney(group.rows.reduce((s, r) => s + r.estTotal, 0))} SAR
            </Typography>
            {group.key !== 'none' && (
              <Button
                size="small"
                onClick={() => {
                  const allSelected = group.rows.every((r) => selected[r.itemRowId]);
                  setSelected((prev) => {
                    const next = { ...prev };
                    for (const row of group.rows) next[row.itemRowId] = !allSelected && row.purchasePacks > 0;
                    return next;
                  });
                }}
              >
                <T>Select group</T>
              </Button>
            )}
          </Stack>
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell padding="checkbox" />
                  <TableCell><T>Item</T></TableCell>
                  <TableCell align="right"><T>Branch demand</T></TableCell>
                  <TableCell align="right"><T>HQ need</T></TableCell>
                  <TableCell align="right"><T>HQ stock</T></TableCell>
                  <TableCell align="right"><T>Inbound</T></TableCell>
                  <TableCell align="right"><T>Net</T></TableCell>
                  <TableCell align="right"><T>Purchase (packs)</T></TableCell>
                  <TableCell align="right"><T>Est. cost</T></TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {group.rows.map((row) => {
                  const packs = packsByItem[row.itemRowId] ?? 0;
                  const selectable = row.vendorRowId !== null;
                  return (
                    <TableRow key={row.itemRowId} selected={selectable && !!selected[row.itemRowId]}>
                      <TableCell padding="checkbox">
                        <input
                          type="checkbox"
                          aria-label={`${tr('Select')} ${row.nameEn}`}
                          checked={selectable && !!selected[row.itemRowId]}
                          disabled={!selectable}
                          onChange={(e) =>
                            setSelected((prev) => ({ ...prev, [row.itemRowId]: e.target.checked }))
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {row.nameAr}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {row.nameEn} · {row.barcode}
                        </Typography>
                        {row.branchBreakdown.length > 0 && (
                          <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
                            {row.branchBreakdown.map((b) => `${branchLabel(b.branchId)}: ${formatQty(b.qty)}`).join(' · ')}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">{formatQty(row.branchDemandQty)}</TableCell>
                      <TableCell align="right">{formatQty(row.hqNeedQty)}</TableCell>
                      <TableCell align="right">{formatQty(row.hqStockQty)}</TableCell>
                      <TableCell align="right">{formatQty(row.inboundQty)}</TableCell>
                      <TableCell align="right">{formatQty(row.netQty)}</TableCell>
                      <TableCell align="right">
                        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', justifyContent: 'flex-end' }}>
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={!selectable}
                            onClick={() =>
                              setPacksByItem((prev) => ({
                                ...prev,
                                [row.itemRowId]: Math.max(0, (prev[row.itemRowId] ?? 0) - 1),
                              }))
                            }
                          >
                            −
                          </Button>
                          <TextField
                            size="small"
                            type="number"
                            value={packs === 0 ? '' : packs}
                            disabled={!selectable}
                            onChange={(e) =>
                              setPacksByItem((prev) => ({
                                ...prev,
                                [row.itemRowId]: Math.max(0, Math.floor(Number(e.target.value) || 0)),
                              }))
                            }
                            sx={{ width: 80 }}
                            slotProps={{ htmlInput: { min: 0, step: 1, 'aria-label': tr('Purchase packs') } }}
                          />
                          <Button
                            size="small"
                            variant="outlined"
                            disabled={!selectable}
                            onClick={() =>
                              setPacksByItem((prev) => ({
                                ...prev,
                                [row.itemRowId]: (prev[row.itemRowId] ?? 0) + 1,
                              }))
                            }
                          >
                            +
                          </Button>
                          <Typography variant="caption" color="text.secondary">
                            × {row.packFactor} {row.orderUnit}
                            {row.purchasePacks !== packs ? ` (${tr('Suggested')} ${formatQty(row.purchasePacks)})` : ''}
                          </Typography>
                        </Stack>
                      </TableCell>
                      <TableCell align="right">
                        {row.unitCostEstimate === null ? (
                          '—'
                        ) : (
                          <>
                            <Typography variant="body2">{formatMoney(packs * row.unitCostEstimate)}</Typography>
                            <Typography variant="caption" color="text.secondary">
                              {row.costSource === 'purchase_invoice'
                                ? tr('from purchase invoice')
                                : row.costSource === 'batch'
                                  ? tr('from batch')
                                  : tr('from item master')}
                            </Typography>
                          </>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        </Paper>
      ))}

      {plan && plan.rows.length === 0 && (
        <Typography color="text.secondary">
          <T>No approved branch demand yet. Approve requests in the inbox first, or include pending demand.</T>
        </Typography>
      )}

      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          variant="contained"
          startIcon={creating ? <CircularProgress size={16} /> : <CheckIcon />}
          disabled={creating || selectedLines.length === 0}
          onClick={() => void createOrders()}
        >
          {tr('Create Purchase Orders')} ({selectedLines.length})
        </Button>
        <Typography variant="body2">
          {tr('Estimated total')} {formatMoney(selectedEstTotal)} SAR
        </Typography>
      </Stack>

      <Typography variant="h6">
        <T>Purchase Orders</T>
      </Typography>
      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>PO No.</T></TableCell>
              <TableCell><T>Vendor</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Lines</T></TableCell>
              <TableCell align="right"><T>Units</T></TableCell>
              <TableCell align="right"><T>Total</T></TableCell>
              <TableCell><T>Created</T></TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {orders.map((order) => (
              <TableRow key={order.id}>
                <TableCell>{order.poNo}</TableCell>
                <TableCell>
                  {order.vendorNameAr} ({order.vendorNameEn})
                </TableCell>
                <TableCell>
                  <Chip size="small" variant="outlined" color={STATUS_COLOR[order.status] ?? 'default'} label={order.status} />
                </TableCell>
                <TableCell align="right">{order.lineCount}</TableCell>
                <TableCell align="right">{formatQty(order.totalBaseQty)}</TableCell>
                <TableCell align="right">{formatMoney(order.total)} SAR</TableCell>
                <TableCell>{order.orderDate}</TableCell>
                <TableCell>
                  <Stack direction="row" spacing={0.5}>
                    {order.status === 'draft' && (
                      <Button size="small" variant="outlined" startIcon={<SendIcon />} onClick={() => void sendOrder(order.id)}>
                        <T>Send</T>
                      </Button>
                    )}
                    <Button size="small" variant="outlined" startIcon={<DownloadIcon />} onClick={() => exportOrder(order)}>
                      CSV
                    </Button>
                  </Stack>
                </TableCell>
              </TableRow>
            ))}
            {orders.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} align="center" sx={{ py: 3 }}>
                  <Typography color="text.secondary">
                    <T>No purchase orders yet.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Stack>
  );
}

// ------------------------------------------------------------------ Distribution & receiving

function DistributionTab({
  branchLabel,
  onNotice,
  onError,
}: {
  branchLabel: (id: string) => string;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const tr = useT();
  const [preview, setPreview] = useState<AllocationPreview | null>(null);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [allocQty, setAllocQty] = useState<Record<string, number>>({});
  const [confirming, setConfirming] = useState(false);
  const [selectedPoId, setSelectedPoId] = useState('');
  const [receiveInputs, setReceiveInputs] = useState<
    Record<string, { packs: number; batchNo: string; expiryDate: string }>
  >({});
  const [receiving, setReceiving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [freshPreview, freshOrders] = await Promise.all([getAllocationPreview(), listPurchaseOrders()]);
      setPreview(freshPreview);
      setOrders(freshOrders);
      const initial: Record<string, number> = {};
      for (const row of freshPreview.rows) initial[row.requestLineId] = row.suggestedAllocQty;
      setAllocQty(initial);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  const receivableOrders = orders.filter((o) =>
    ['sent', 'confirmed', 'partially_received'].includes(o.status),
  );
  const selectedPo = orders.find((o) => o.id === selectedPoId) ?? null;

  useEffect(() => {
    if (!selectedPo) return;
    const initial: Record<string, { packs: number; batchNo: string; expiryDate: string }> = {};
    for (const line of selectedPo.lines ?? []) {
      initial[line.itemRowId + ':' + line.lineNo] = {
        packs: Math.max(0, (line.baseQty - line.receivedQty) / line.packFactor),
        batchNo: '',
        expiryDate: '',
      };
    }
    setReceiveInputs(initial);
    // Re-initialize only when switching orders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPoId]);

  const confirm = useCallback(async () => {
    const decisions = (preview?.rows ?? [])
      .map((row) => ({ requestLineId: row.requestLineId, qtyBase: allocQty[row.requestLineId] ?? 0 }))
      .filter((d) => d.qtyBase > 0);
    if (decisions.length === 0) return;
    setConfirming(true);
    try {
      const outcome = await confirmAllocation(decisions);
      onNotice(
        `${tr('Allocation confirmed')}: ${outcome.transfers
          .map((t) => `${t.transferNo} (${branchLabel(t.toBranchId)})`)
          .join(', ')}`,
      );
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setConfirming(false);
    }
  }, [allocQty, branchLabel, load, onError, onNotice, preview, tr]);

  const receive = useCallback(async () => {
    if (!selectedPo) return;
    const lines = (selectedPo.lines ?? [])
      .map((line) => {
        const input = receiveInputs[`${line.itemRowId}:${line.lineNo}`];
        return {
          poLineId: line.id,
          receivedPacks: input?.packs ?? 0,
          batchNo: input?.batchNo ?? '',
          expiryDate: input?.expiryDate ?? '',
          line,
        };
      })
      .filter((l) => l.receivedPacks > 0);
    if (lines.length === 0) return;
    if (lines.some((l) => !l.batchNo.trim() || !l.expiryDate)) {
      onError(tr('Batch number and expiry are required for every received line.'));
      return;
    }
    setReceiving(true);
    try {
      await receivePurchaseOrder(
        selectedPo.id,
        lines.map(({ poLineId, receivedPacks, batchNo, expiryDate }) => ({
          poLineId,
          receivedPacks,
          batchNo: batchNo.trim(),
          expiryDate,
        })),
      );
      onNotice(`${tr('Purchase order received')}: ${selectedPo.poNo}`);
      await load();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setReceiving(false);
    }
  }, [load, onError, onNotice, receiveInputs, selectedPo, tr]);

  if (loading && !preview) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h6" gutterBottom>
          <T>Allocation Preview (FEFO)</T>
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          <T>Critical requests first, then shortest cover, then oldest. Batches are picked earliest-expiry first; anything HQ cannot cover now shows as backorder with its purchase-order ETA.</T>
        </Typography>
        {preview && (
          <Alert severity="info" sx={{ mb: 1 }}>
            {tr('Remaining')} {formatQty(preview.totals.remainingUnits)} · {tr('Allocatable now')}{' '}
            {formatQty(preview.totals.allocatableUnits)} · {tr('On backorder')}{' '}
            {formatQty(preview.totals.backorderUnits)}
          </Alert>
        )}
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell><T>Item</T></TableCell>
                <TableCell><T>Branch / Request</T></TableCell>
                <TableCell><T>Priority</T></TableCell>
                <TableCell align="right"><T>Remaining</T></TableCell>
                <TableCell><T>FEFO batch</T></TableCell>
                <TableCell><T>Incoming PO</T></TableCell>
                <TableCell align="right"><T>Backorder</T></TableCell>
                <TableCell align="right"><T>Allocate now</T></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {(preview?.rows ?? []).map((row) => (
                <TableRow key={row.requestLineId}>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 600 }}>
                      {row.itemNameAr}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {row.itemNameEn} · {row.orderUnit} × {row.packFactor}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    {branchLabel(row.branchId)}
                    <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
                      {row.requestNo}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      variant="outlined"
                      color={row.priority === 'critical' ? 'error' : row.priority === 'urgent' ? 'warning' : 'default'}
                      label={row.priority}
                    />
                  </TableCell>
                  <TableCell align="right">{formatQty(row.remainingBaseQty)}</TableCell>
                  <TableCell>
                    {row.fefoBatches.length === 0
                      ? '—'
                      : row.fefoBatches
                          .map((b) => `${b.batchNo} (${b.expiryDate}): ${formatQty(b.availableQty)}`)
                          .join(' · ')}
                  </TableCell>
                  <TableCell>
                    {row.incomingPo
                      ? `${row.incomingPo.poNo} · ${row.incomingPo.status}${row.incomingPo.expectedDate ? ` · ${row.incomingPo.expectedDate}` : ''} (${formatQty(row.incomingSourcedQty)})`
                      : '—'}
                  </TableCell>
                  <TableCell align="right">
                    {row.backorderQty > 0 ? (
                      <Chip size="small" color="warning" label={formatQty(row.backorderQty)} />
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <TextField
                      size="small"
                      type="number"
                      value={allocQty[row.requestLineId] ?? 0}
                      onChange={(e) =>
                        setAllocQty((prev) => ({
                          ...prev,
                          [row.requestLineId]: Math.max(
                            0,
                            Math.min(row.remainingBaseQty, Math.floor(Number(e.target.value) || 0)),
                          ),
                        }))
                      }
                      sx={{ width: 110 }}
                      slotProps={{ htmlInput: { min: 0, max: row.remainingBaseQty, step: 1, 'aria-label': tr('Allocate now') } }}
                    />
                  </TableCell>
                </TableRow>
              ))}
              {(preview?.rows.length ?? 0) === 0 && (
                <TableRow>
                  <TableCell colSpan={8} align="center" sx={{ py: 3 }}>
                    <Typography color="text.secondary">
                      <T>Nothing awaiting allocation.</T>
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', mt: 2 }}>
          <Button
            variant="contained"
            startIcon={confirming ? <CircularProgress size={16} /> : <CheckIcon />}
            disabled={confirming || (preview?.rows.every((r) => (allocQty[r.requestLineId] ?? 0) === 0) ?? true)}
            onClick={() => void confirm()}
          >
            <T>Confirm Allocation</T>
          </Button>
          <Typography variant="caption" color="text.secondary">
            <T>Creates pending stock transfers for branches to approve at receiving.</T>
          </Typography>
        </Stack>
      </Box>

      <Box>
        <Typography variant="h6" gutterBottom>
          <T>Receive Purchase Order</T>
        </Typography>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', flexWrap: 'wrap', mb: 1 }}>
          <TextField
            select
            size="small"
            label={tr('Purchase order')}
            value={selectedPoId}
            onChange={(e) => setSelectedPoId(e.target.value)}
            sx={{ minWidth: 300 }}
          >
            <MenuItem value="">{tr('Choose a sent order')}</MenuItem>
            {receivableOrders.map((order) => (
              <MenuItem key={order.id} value={order.id}>
                {order.poNo} — {order.vendorNameEn} ({order.status})
              </MenuItem>
            ))}
          </TextField>
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => void load()} disabled={loading}>
            <T>Refresh</T>
          </Button>
        </Stack>

        {selectedPo ? (
          <>
            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Item</T></TableCell>
                    <TableCell align="right"><T>Ordered</T></TableCell>
                    <TableCell align="right"><T>Received</T></TableCell>
                    <TableCell align="right"><T>Receive (packs)</T></TableCell>
                    <TableCell><T>Batch No.</T></TableCell>
                    <TableCell><T>Expiry</T></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {(selectedPo.lines ?? []).map((line) => {
                    const key = `${line.itemRowId}:${line.lineNo}`;
                    const input = receiveInputs[key] ?? { packs: 0, batchNo: '', expiryDate: '' };
                    const remainingPacks = (line.baseQty - line.receivedQty) / line.packFactor;
                    return (
                      <TableRow key={key}>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {line.itemNameAr}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {line.itemNameEn} · {tr('Cost')} {line.unitCost}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          {formatQty(line.orderedQty)} {line.orderUnit}
                        </TableCell>
                        <TableCell align="right">
                          {formatQty(line.receivedQty)} / {formatQty(line.baseQty)}
                        </TableCell>
                        <TableCell align="right">
                          <TextField
                            size="small"
                            type="number"
                            value={input.packs === 0 ? '' : input.packs}
                            disabled={remainingPacks <= 0}
                            onChange={(e) =>
                              setReceiveInputs((prev) => ({
                                ...prev,
                                [key]: {
                                  ...input,
                                  packs: Math.max(0, Math.min(remainingPacks, Math.floor(Number(e.target.value) || 0))),
                                },
                              }))
                            }
                            sx={{ width: 100 }}
                            slotProps={{ htmlInput: { min: 0, max: remainingPacks, step: 1, 'aria-label': tr('Receive (packs)') } }}
                          />
                        </TableCell>
                        <TableCell>
                          <TextField
                            size="small"
                            value={input.batchNo}
                            disabled={remainingPacks <= 0}
                            onChange={(e) =>
                              setReceiveInputs((prev) => ({ ...prev, [key]: { ...input, batchNo: e.target.value } }))
                            }
                            sx={{ width: 140 }}
                          />
                        </TableCell>
                        <TableCell>
                          <TextField
                            size="small"
                            type="date"
                            value={input.expiryDate}
                            disabled={remainingPacks <= 0}
                            slotProps={{ inputLabel: { shrink: true } }}
                            onChange={(e) =>
                              setReceiveInputs((prev) => ({ ...prev, [key]: { ...input, expiryDate: e.target.value } }))
                            }
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </TableContainer>
            <Button
              variant="contained"
              sx={{ mt: 2 }}
              startIcon={receiving ? <CircularProgress size={16} /> : <CheckIcon />}
              disabled={receiving}
              onClick={() => void receive()}
            >
              <T>Receive Goods</T>
            </Button>
          </>
        ) : (
          <Typography color="text.secondary">
            <T>Select a sent purchase order to record its delivery into HQ stock.</T>
          </Typography>
        )}
      </Box>
    </Stack>
  );
}

// ------------------------------------------------------------------ Notifications bell

function NotificationsBell({
  branchLabel,
  onError,
}: {
  branchLabel: (id: string) => string;
  onError: (msg: string) => void;
}) {
  const tr = useT();
  const [items, setItems] = useState<ReplenishmentNotification[]>([]);
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => {
    try {
      setItems(await getNotifications());
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }, [onError]);
  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);
  const critical = items.filter((i) => i.severity === 'critical').length;
  return (
    <>
      <IconButton aria-label={tr('Notifications')} onClick={() => setOpen(true)}>
        <Badge badgeContent={items.length} color={critical > 0 ? 'error' : 'warning'}>
          <NotificationsIcon />
        </Badge>
      </IconButton>
      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          <T>Notifications</T>
        </DialogTitle>
        <DialogContent>
          {items.length === 0 ? (
            <Typography color="text.secondary">
              <T>No active notifications.</T>
            </Typography>
          ) : (
            <Stack spacing={1}>
              {items.map((item, index) => (
                <Alert
                  key={index}
                  severity={item.severity === 'critical' ? 'error' : item.severity === 'warning' ? 'warning' : 'info'}
                >
                  <strong>{item.type}</strong>
                  {item.requestNo ? ` · ${item.requestNo}` : ''}
                  {item.poNo ? ` · ${item.poNo}` : ''}
                  {item.itemName && item.type !== 'request_decided' ? ` · ${item.itemName}` : ''}
                  {item.branchId ? ` · ${branchLabel(item.branchId)}` : ''}
                  {item.ageHours !== null ? ` · ${item.ageHours}h` : ''}
                  {item.expectedDate ? ` · ${tr('Expected')} ${item.expectedDate}` : ''}
                  {item.type === 'request_decided' && item.itemName ? ` · ${item.itemName}` : ''}
                </Alert>
              ))}
            </Stack>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => void load()}>
            <T>Refresh</T>
          </Button>
          <Button onClick={() => setOpen(false)}>
            <T>Close</T>
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

// ------------------------------------------------------------------ Policies

const POLICY_FIELDS: Array<{
  key: keyof ReplenishmentPolicyValues;
  label: string;
  type?: 'number' | 'select' | 'switch';
}> = [
  { key: 'coverDays', label: 'Cover days', type: 'number' },
  { key: 'safetyDays', label: 'Safety days', type: 'number' },
  { key: 'safetyMode', label: 'Safety mode', type: 'select' },
  { key: 'serviceLevel', label: 'Service level', type: 'number' },
  { key: 'branchLeadTimeDays', label: 'Branch lead time (days)', type: 'number' },
  { key: 'salesWindowDays', label: 'Sales window (days)', type: 'number' },
  { key: 'maxCoverDays', label: 'Max cover (days)', type: 'number' },
  { key: 'nearExpiryDays', label: 'Near-expiry (days)', type: 'number' },
  { key: 'minOrderQty', label: 'Min order qty', type: 'number' },
  { key: 'orderMultipleOverride', label: 'Order multiple override', type: 'number' },
  { key: 'autoSuggest', label: 'Auto-suggest', type: 'switch' },
];

function PoliciesTab({
  branches,
  onNotice,
  onError,
}: {
  branches: Branch[];
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}) {
  const tr = useT();
  const [policies, setPolicies] = useState<PolicyDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [scopeType, setScopeType] = useState('company');
  const [scopeId, setScopeId] = useState('');
  const [form, setForm] = useState<Record<string, string>>({});
  const [autoSuggest, setAutoSuggest] = useState(true);
  const [saving, setSaving] = useState(false);
  const [previewBranchId, setPreviewBranchId] = useState('');
  const [effective, setEffective] = useState<ReplenishmentPolicyValues | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setPolicies(await getPolicies());
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  const loadEffective = useCallback(async () => {
    try {
      setEffective(await getEffectivePolicy(previewBranchId || undefined));
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    }
  }, [onError, previewBranchId]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void loadEffective();
  }, [loadEffective]);

  const openEdit = useCallback((policy?: PolicyDto) => {
    setScopeType(policy?.scopeType ?? 'company');
    setScopeId(policy?.scopeId ?? '');
    const initial: Record<string, string> = {};
    for (const field of POLICY_FIELDS) {
      const value = policy?.[field.key as keyof PolicyDto];
      initial[field.key] = value === undefined || value === null ? '' : String(value);
    }
    setForm(initial);
    setAutoSuggest(policy?.autoSuggest ?? true);
    setEditOpen(true);
  }, []);

  const save = useCallback(async () => {
    const values: Partial<ReplenishmentPolicyValues> = { autoSuggest };
    for (const field of POLICY_FIELDS) {
      if (field.key === 'autoSuggest' || field.key === 'safetyMode') continue;
      const raw = form[field.key]?.trim();
      if (raw !== undefined && raw !== '') {
        (values as unknown as Record<string, unknown>)[field.key] = Number(raw);
      }
    }
    const mode = form.safetyMode?.trim();
    if (mode) values.safetyMode = mode;
    setSaving(true);
    try {
      await upsertPolicy({ scopeType, scopeId: scopeType === 'company' ? null : scopeId, values });
      onNotice(tr('Policy saved'));
      setEditOpen(false);
      await load();
      await loadEffective();
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [autoSuggest, form, load, loadEffective, onError, onNotice, scopeId, scopeType, tr]);

  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Button variant="contained" onClick={() => openEdit()}>
          <T>New Policy</T>
        </Button>
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => void load()} disabled={loading}>
          <T>Refresh</T>
        </Button>
        <TextField
          select
          size="small"
          label={tr('Preview effective policy for branch')}
          value={previewBranchId}
          onChange={(e) => setPreviewBranchId(e.target.value)}
          sx={{ minWidth: 260 }}
        >
          <MenuItem value="">{tr('Terminal branch')}</MenuItem>
          {branches.map((branch) => (
            <MenuItem key={branch.id} value={branch.id}>
              {branch.code} — {branch.nameEn}
            </MenuItem>
          ))}
        </TextField>
      </Stack>

      {effective && (
        <Alert severity="info">
          {tr('Effective policy')}: {tr('Cover')} {effective.coverDays}d · {tr('Safety')} {effective.safetyDays}d (
          {effective.safetyMode}) · {tr('Service level')} {effective.serviceLevel} · {tr('Lead time')}{' '}
          {effective.branchLeadTimeDays}d · {tr('Window')} {effective.salesWindowDays}d · {tr('Max cover')}{' '}
          {effective.maxCoverDays}d · {tr('Near expiry')} {effective.nearExpiryDays}d · {tr('Min order')}{' '}
          {effective.minOrderQty} · {effective.autoSuggest ? tr('Auto-suggest on') : tr('Auto-suggest off')}
        </Alert>
      )}

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Scope</T></TableCell>
              <TableCell><T>Scope ID</T></TableCell>
              <TableCell align="right"><T>Cover days</T></TableCell>
              <TableCell align="right"><T>Safety days</T></TableCell>
              <TableCell align="right"><T>Service level</T></TableCell>
              <TableCell align="right"><T>Window</T></TableCell>
              <TableCell align="right"><T>Max cover</T></TableCell>
              <TableCell><T>Auto-suggest</T></TableCell>
              <TableCell><T>Updated by</T></TableCell>
              <TableCell />
            </TableRow>
          </TableHead>
          <TableBody>
            {policies.map((policy) => (
              <TableRow key={policy.id}>
                <TableCell>{policy.scopeType}</TableCell>
                <TableCell>{policy.scopeId ?? '—'}</TableCell>
                <TableCell align="right">{policy.coverDays ?? '—'}</TableCell>
                <TableCell align="right">{policy.safetyDays ?? '—'}</TableCell>
                <TableCell align="right">{policy.serviceLevel ?? '—'}</TableCell>
                <TableCell align="right">{policy.salesWindowDays ?? '—'}</TableCell>
                <TableCell align="right">{policy.maxCoverDays ?? '—'}</TableCell>
                <TableCell>{policy.autoSuggest === false ? tr('Off') : tr('On')}</TableCell>
                <TableCell>{policy.updatedBy ?? '—'}</TableCell>
                <TableCell>
                  <Button size="small" variant="outlined" onClick={() => openEdit(policy)}>
                    <T>Edit</T>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {policies.length === 0 && !loading && (
              <TableRow>
                <TableCell colSpan={10} align="center" sx={{ py: 3 }}>
                  <Typography color="text.secondary">
                    <T>No policies stored — documented defaults apply.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={editOpen} onClose={() => setEditOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          <T>Edit Policy</T>
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField select label={tr('Scope')} value={scopeType} onChange={(e) => setScopeType(e.target.value)}>
              {['company', 'branch', 'category', 'item'].map((scope) => (
                <MenuItem key={scope} value={scope}>
                  {scope}
                </MenuItem>
              ))}
            </TextField>
            {scopeType === 'branch' ? (
              <TextField select label={tr('Branch')} value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                {branches.map((branch) => (
                  <MenuItem key={branch.id} value={branch.id}>
                    {branch.code} — {branch.nameEn}
                  </MenuItem>
                ))}
              </TextField>
            ) : scopeType !== 'company' ? (
              <TextField
                label={scopeType === 'item' ? tr('Item row ID') : tr('Category ID')}
                value={scopeId}
                onChange={(e) => setScopeId(e.target.value)}
              />
            ) : null}
            {POLICY_FIELDS.filter((f) => f.key !== 'autoSuggest').map((field) =>
              field.type === 'select' ? (
                <TextField
                  key={field.key}
                  select
                  label={tr(field.label)}
                  value={form[field.key] ?? ''}
                  onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))}
                >
                  <MenuItem value="">{tr('(keep inherited)')}</MenuItem>
                  <MenuItem value="days">days</MenuItem>
                  <MenuItem value="statistical">statistical</MenuItem>
                </TextField>
              ) : (
                <TextField
                  key={field.key}
                  label={tr(field.label)}
                  type="number"
                  value={form[field.key] ?? ''}
                  onChange={(e) => setForm((prev) => ({ ...prev, [field.key]: e.target.value }))}
                />
              ),
            )}
            <FormControlLabel
              control={<Switch checked={autoSuggest} onChange={(e) => setAutoSuggest(e.target.checked)} />}
              label={tr('Auto-suggest')}
            />
            <Typography variant="caption" color="text.secondary">
              <T>Empty fields inherit from the wider scope (item &gt; category &gt; branch &gt; company).</T>
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditOpen(false)}>
            <T>Cancel</T>
          </Button>
          <Button variant="contained" disabled={saving} onClick={() => void save()}>
            <T>Save</T>
          </Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

// ------------------------------------------------------------------ Reports

function SyncBranchesSection({ branchLabel }: { branchLabel: (id: string) => string }) {
  const tr = useT();
  const [rows, setRows] = useState<SyncBranchRow[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getSyncBranches()
      .then((res) => { if (!cancelled) setRows(res.branches); })
      .catch(() => { if (!cancelled) setRows([]); });
    return () => { cancelled = true; };
  }, []);

  if (rows === null) return null;

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        <T>Branch Sync Monitoring</T>
      </Typography>
      <TableContainer component={Paper} variant="outlined">
        <Table size="small" aria-label={tr('Branch Sync Monitoring')}>
          <TableHead>
            <TableRow>
              <TableCell><T>Branch</T></TableCell>
              <TableCell align="right"><T>Messages received</T></TableCell>
              <TableCell><T>Last acknowledgement</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map((row) => (
              <TableRow key={row.branchId}>
                <TableCell>{branchLabel(row.branchId)}</TableCell>
                <TableCell align="right">{formatQty(row.messagesReceived)}</TableCell>
                <TableCell>{row.lastAckAt ? new Date(row.lastAckAt).toLocaleString() : '—'}</TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={3} align="center" sx={{ py: 3 }}>
                  <Typography color="text.secondary">
                    <T>No branch sync data yet.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}

function StockReconciliationSection({ branchLabel }: { branchLabel: (id: string) => string }) {
  const tr = useT();
  const [branches, setBranches] = useState<SyncBranchRow[]>([]);
  const [branchId, setBranchId] = useState('');
  const [report, setReport] = useState<SyncReconciliation | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getSyncBranches()
      .then((res) => {
        if (cancelled) return;
        setBranches(res.branches);
        if (res.branches[0]) setBranchId(res.branches[0].branchId);
      })
      .catch(() => { if (!cancelled) setBranches([]); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!branchId) return;
    let cancelled = false;
    void getSyncReconciliation(branchId)
      .then((res) => { if (!cancelled) setReport(res); })
      .catch(() => { if (!cancelled) setReport(null); });
    return () => { cancelled = true; };
  }, [branchId]);

  if (branches.length === 0) return null;

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        <T>Stock reconciliation</T>
      </Typography>
      <Stack spacing={1.5}>
        <TextField
          select
          size="small"
          label={<T>Branch</T>}
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          sx={{ maxWidth: 320 }}
        >
          {branches.map((b) => (
            <MenuItem key={b.branchId} value={b.branchId}>{branchLabel(b.branchId)}</MenuItem>
          ))}
        </TextField>
        {report && (
          <>
            <Typography variant="body2">
              {report.balanced ? (
                <Chip size="small" color="success" label={tr('Balanced')} />
              ) : (
                <Chip size="small" color="error" label={`${report.mismatches.length} ${tr('mismatches')}`} />
              )}{' '}
              <Typography component="span" variant="caption" color="text.secondary">
                {tr('Checked batches')}: {report.checked} · {tr('Movements')}: {report.movementCount}
              </Typography>
            </Typography>
            {report.mismatches.length > 0 && (
              <TableContainer component={Paper} variant="outlined">
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell><T>Batch</T></TableCell>
                      <TableCell align="right"><T>Ledger balance</T></TableCell>
                      <TableCell align="right"><T>On hand</T></TableCell>
                      <TableCell align="right"><T>Delta</T></TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {report.mismatches.map((m) => (
                      <TableRow key={m.batchId}>
                        <TableCell>{m.batchNo}</TableCell>
                        <TableCell align="right">{m.ledgerBalance}</TableCell>
                        <TableCell align="right">{m.qtyOnHand}</TableCell>
                        <TableCell align="right">{m.delta}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </>
        )}
      </Stack>
    </Box>
  );
}

function ReportsTab({
  branchLabel,
  onError,
}: {
  branchLabel: (id: string) => string;
  onError: (msg: string) => void;
}) {
  const tr = useT();
  const [fillRows, setFillRows] = useState<FillRateRow[]>([]);
  const [fillTotals, setFillTotals] = useState<Omit<FillRateRow, 'branchId'> | null>(null);
  const [cycle, setCycle] = useState<CycleTimeReport | null>(null);
  const [stockouts, setStockouts] = useState<StockoutRow[]>([]);
  const [otifRows, setOtifRows] = useState<VendorOtifRow[]>([]);
  const [otifTotals, setOtifTotals] = useState<Omit<VendorOtifRow, 'vendorId' | 'vendorNo' | 'vendorNameEn'> | null>(null);
  const [accuracyRows, setAccuracyRows] = useState<SuggestionAccuracyRow[]>([]);
  const [accuracyTotals, setAccuracyTotals] = useState<Omit<SuggestionAccuracyRow, 'branchId'> | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [fill, cycleTime, outs, otif, accuracy] = await Promise.all([
        getFillRate(), getCycleTime(), getStockouts(), getVendorOtif(), getSuggestionAccuracy(),
      ]);
      setFillRows(fill.rows);
      setFillTotals(fill.totals);
      setCycle(cycleTime);
      setStockouts(outs);
      setOtifRows(otif.rows);
      setOtifTotals(otif.totals);
      setAccuracyRows(accuracy.rows);
      setAccuracyTotals(accuracy.totals);
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onError]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  const pct = (value: number | null) => (value === null ? '—' : `${Math.round(value * 1000) / 10}%`);
  const statLine = (label: string, stats: CycleTimeReport['submitToReview']) => (
    <Typography variant="body2">
      <strong>{label}:</strong> {stats.count} · {tr('Avg')} {stats.avgHours ?? '—'}h · P50 {stats.p50Hours ?? '—'}h · P95{' '}
      {stats.p95Hours ?? '—'}h
    </Typography>
  );

  if (loading && !cycle) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Stack spacing={3}>
      <Stack direction="row" sx={{ justifyContent: 'flex-end' }}>
        <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => void load()} disabled={loading}>
          <T>Refresh</T>
        </Button>
      </Stack>

      <SyncBranchesSection branchLabel={branchLabel} />
      <StockReconciliationSection branchLabel={branchLabel} />

      <Box>
        <Typography variant="h6" gutterBottom>
          <T>Fill Rate by Branch</T>
        </Typography>
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell><T>Branch</T></TableCell>
                <TableCell align="right"><T>Requested units</T></TableCell>
                <TableCell align="right"><T>Approved units</T></TableCell>
                <TableCell align="right"><T>Fulfilled units</T></TableCell>
                <TableCell align="right"><T>Approval rate</T></TableCell>
                <TableCell align="right"><T>Fill rate</T></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {fillRows.map((row) => (
                <TableRow key={row.branchId}>
                  <TableCell>{branchLabel(row.branchId)}</TableCell>
                  <TableCell align="right">{formatQty(row.requestedBaseQty)}</TableCell>
                  <TableCell align="right">{formatQty(row.approvedBaseQty)}</TableCell>
                  <TableCell align="right">{formatQty(row.fulfilledBaseQty)}</TableCell>
                  <TableCell align="right">{pct(row.approvalRate)}</TableCell>
                  <TableCell align="right">{pct(row.fillRate)}</TableCell>
                </TableRow>
              ))}
              {fillTotals && (
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell sx={{ fontWeight: 700 }}>
                    <T>Total</T>
                  </TableCell>
                  <TableCell align="right">{formatQty(fillTotals.requestedBaseQty)}</TableCell>
                  <TableCell align="right">{formatQty(fillTotals.approvedBaseQty)}</TableCell>
                  <TableCell align="right">{formatQty(fillTotals.fulfilledBaseQty)}</TableCell>
                  <TableCell align="right">{pct(fillTotals.approvalRate)}</TableCell>
                  <TableCell align="right">{pct(fillTotals.fillRate)}</TableCell>
                </TableRow>
              )}
              {fillRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} align="center" sx={{ py: 3 }}>
                    <Typography color="text.secondary">
                      <T>No decided requests yet.</T>
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>

      <Box>
        <Typography variant="h6" gutterBottom>
          <T>Cycle Time</T>
        </Typography>
        {cycle ? (
          <Stack spacing={1}>
            {statLine(tr('Submit → Review'), cycle.submitToReview)}
            {statLine(tr('Submit → Receive'), cycle.submitToReceive)}
            <Typography variant="caption" color="text.secondary">
              {tr('Received requests')}: {cycle.receivedRequests}
            </Typography>
          </Stack>
        ) : null}
      </Box>

      <Box>
        <Typography variant="h6" gutterBottom>
          <T>Current Stockouts (90 days)</T>
        </Typography>
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell><T>Branch</T></TableCell>
                <TableCell><T>Item</T></TableCell>
                <TableCell align="right"><T>Net sold (90d)</T></TableCell>
                <TableCell align="right"><T>Daily avg</T></TableCell>
                <TableCell><T>Last sale</T></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {stockouts.map((row) => (
                <TableRow key={`${row.branchId}:${row.itemRowId}`}>
                  <TableCell>{branchLabel(row.branchId)}</TableCell>
                  <TableCell>
                    {row.nameEn} ({row.barcode})
                  </TableCell>
                  <TableCell align="right">{formatQty(row.netQty90)}</TableCell>
                  <TableCell align="right">{row.avgDaily90}</TableCell>
                  <TableCell>{row.lastSaleDate ?? '—'}</TableCell>
                </TableRow>
              ))}
              {stockouts.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} align="center" sx={{ py: 3 }}>
                    <Typography color="text.secondary">
                      <T>No stocked-out items with recent sales.</T>
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>

      <Box>
        <Typography variant="h6" gutterBottom>
          <T>Vendor OTIF</T>
        </Typography>
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell><T>Vendor</T></TableCell>
                <TableCell align="right"><T>Received orders</T></TableCell>
                <TableCell align="right"><T>On time</T></TableCell>
                <TableCell align="right"><T>OTIF</T></TableCell>
                <TableCell align="right"><T>Avg days late</T></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {otifRows.map((row) => (
                <TableRow key={row.vendorId}>
                  <TableCell>
                    {row.vendorNameEn} ({row.vendorNo ?? row.vendorId})
                  </TableCell>
                  <TableCell align="right">{row.datedReceived}</TableCell>
                  <TableCell align="right">{row.onTime}</TableCell>
                  <TableCell align="right">{pct(row.otifRate)}</TableCell>
                  <TableCell align="right">{row.avgDaysLate ?? '—'}</TableCell>
                </TableRow>
              ))}
              {otifTotals && (
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell sx={{ fontWeight: 700 }}>
                    <T>Total</T>
                  </TableCell>
                  <TableCell align="right">{otifTotals.datedReceived}</TableCell>
                  <TableCell align="right">{otifTotals.onTime}</TableCell>
                  <TableCell align="right">{pct(otifTotals.otifRate)}</TableCell>
                  <TableCell align="right">{otifTotals.avgDaysLate ?? '—'}</TableCell>
                </TableRow>
              )}
              {otifRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} align="center" sx={{ py: 3 }}>
                    <Typography color="text.secondary">
                      <T>No received purchase orders yet.</T>
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>

      <Box>
        <Typography variant="h6" gutterBottom>
          <T>Suggestion Accuracy</T>
        </Typography>
        <TableContainer component={Paper} variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell><T>Branch</T></TableCell>
                <TableCell align="right"><T>Lines</T></TableCell>
                <TableCell align="right"><T>Accepted as suggested</T></TableCell>
                <TableCell align="right"><T>Edited</T></TableCell>
                <TableCell align="right"><T>Accuracy</T></TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {accuracyRows.map((row) => (
                <TableRow key={row.branchId}>
                  <TableCell>{branchLabel(row.branchId)}</TableCell>
                  <TableCell align="right">{row.lines}</TableCell>
                  <TableCell align="right">{row.accepted}</TableCell>
                  <TableCell align="right">{row.edited}</TableCell>
                  <TableCell align="right">{pct(row.accuracyRate)}</TableCell>
                </TableRow>
              ))}
              {accuracyTotals && (
                <TableRow sx={{ bgcolor: 'action.hover' }}>
                  <TableCell sx={{ fontWeight: 700 }}>
                    <T>Total</T>
                  </TableCell>
                  <TableCell align="right">{accuracyTotals.lines}</TableCell>
                  <TableCell align="right">{accuracyTotals.accepted}</TableCell>
                  <TableCell align="right">{accuracyTotals.edited}</TableCell>
                  <TableCell align="right">{pct(accuracyTotals.accuracyRate)}</TableCell>
                </TableRow>
              )}
              {accuracyRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} align="center" sx={{ py: 3 }}>
                    <Typography color="text.secondary">
                      <T>No decided requests yet.</T>
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>
    </Stack>
  );
}

