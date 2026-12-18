import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent,
  DialogTitle, Drawer, IconButton, InputAdornment, MenuItem, Paper, Stack, Table,
  TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import RefreshIcon from '@mui/icons-material/Refresh';
import { T, useT } from '../../i18n';
import {
  cancelReplenishmentRequest, confirmRequestReceipt, createReplenishmentRequest, getNotifications, getShortage, listReplenishmentRequests,
} from '../../api/replenishmentApi';
import type {
  ReplenishmentPriority, ReplenishmentRequest, ShortageItem, ShortageResponse,
} from '../../types/replenishment';
import type { Item } from '../../types/catalog';
import {
  coverFraction, formatCoverDays, matchesFilter, matchesSearch, needsOverrideReason,
  packsToBase, rowKey, type DraftState, type ShortageFilter,
} from '../../utils/replenishment';
import { useCatalogStore } from '../../store/catalogStore';
import { itemCodes } from '../../utils/itemMaster';
import { gs1LookupCodes } from '../../utils/gs1';
import { useBranchBatches, useCurrentBranchId } from '../../store/branchSelectors';
import { formatQty } from '../../utils/format';

const SEVERITY_COLOR: Record<ShortageItem['severity'], 'error' | 'warning' | 'info' | 'default'> = {
  out: 'error',
  critical: 'error',
  soon: 'warning',
  low: 'info',
  ok: 'default',
};

const STATUS_COLOR: Record<ReplenishmentRequest['status'], 'warning' | 'success' | 'error' | 'info' | 'default'> = {
  submitted: 'warning',
  approved: 'success',
  partially_approved: 'info',
  rejected: 'error',
  allocated: 'success',
  fulfilled: 'success',
  received: 'success',
  closed: 'default',
  cancelled: 'default',
};

interface StoredDraft {
  lines: DraftState;
  manual: ShortageItem[];
}

function draftKey(branchId: string): string {
  return `replenishment-draft:${branchId}`;
}

function loadDraft(branchId: string): StoredDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(branchId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredDraft;
    if (!parsed || typeof parsed !== 'object' || !parsed.lines) return null;
    return { lines: parsed.lines, manual: Array.isArray(parsed.manual) ? parsed.manual : [] };
  } catch {
    return null;
  }
}

// Phase 1 (branch): "Shortages & Request". The suggestions come from the server shortage feed
// (SQL daily-sales aggregate + batch balances); this screen only chooses quantities and submits
// them as a replenishment request. Selections and manual lines autosave to a local draft so a
// closed tab never loses the work; the submitted request itself is the server record.
export default function BranchShortagePage() {
  const tr = useT();
  const branchId = useCurrentBranchId();
  const catalogItems = useCatalogStore((s) => s.items);
  const branchBatches = useBranchBatches();

  const [data, setData] = useState<ShortageResponse | null>(null);
  const [lowCoverCount, setLowCoverCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<ShortageFilter>('all');
  const [search, setSearch] = useState('');
  const [lines, setLines] = useState<DraftState>({});
  const [manual, setManual] = useState<ShortageItem[]>([]);
  const [whyItem, setWhyItem] = useState<ShortageItem | null>(null);

  const [submitOpen, setSubmitOpen] = useState(false);
  const [priority, setPriority] = useState<ReplenishmentPriority>('normal');
  const [neededBy, setNeededBy] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef(crypto.randomUUID());

  const [manualOpen, setManualOpen] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [myRequests, setMyRequests] = useState<ReplenishmentRequest[]>([]);
  const [requestsLoading, setRequestsLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const shortage = await getShortage();
      setData(shortage);
      setError(null);
      // Daily-reminder proxy: critical/out items needing attention today (advisory only).
      getNotifications()
        .then((items) => setLowCoverCount(items.filter((i) => i.type === 'low_cover').length))
        .catch(() => setLowCoverCount(0));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  // Initialize the grid from the saved draft (quantities the cashier already chose) or from the
  // server suggestions. Runs once per fresh feed so a refresh never stomps in-progress edits.
  const initializedAtRef = useRef<string | null>(null);
  useEffect(() => {
    if (!data || initializedAtRef.current === data.generatedAt) return;
    initializedAtRef.current = data.generatedAt;
    const draft = loadDraft(data.branch.id);
    const next: DraftState = {};
    for (const item of data.items) {
      if (item.openRequest) continue;
      const saved = draft?.lines[rowKey(item)];
      next[rowKey(item)] = saved
        ? { packs: Math.max(0, saved.packs || 0), overrideReason: saved.overrideReason ?? '' }
        : { packs: item.packCount, overrideReason: '' };
    }
    setLines(next);
    setManual(draft?.manual ?? []);
  }, [data]);

  // Autosave the draft whenever the choices change (branch-scoped, so terminals never share one).
  useEffect(() => {
    if (!data) return;
    try {
      localStorage.setItem(draftKey(data.branch.id), JSON.stringify({ lines, manual } satisfies StoredDraft));
    } catch {
      // A full/blocked localStorage must never break the screen; the draft is a convenience only.
    }
  }, [data, lines, manual]);

  const allRows = useMemo<ShortageItem[]>(() => {
    const serverRows = data?.items ?? [];
    const serverKeys = new Set(serverRows.map(rowKey));
    return [...serverRows, ...manual.filter((m) => !serverKeys.has(rowKey(m)))];
  }, [data, manual]);

  const visibleRows = useMemo(
    () => allRows.filter((item) => matchesFilter(item, filter) && matchesSearch(item, search)),
    [allRows, filter, search],
  );

  const counts = useMemo(() => {
    const actionable = allRows.filter((i) => !i.openRequest);
    return {
      all: allRows.length,
      out: actionable.filter((i) => i.severity === 'out').length,
      critical: actionable.filter((i) => i.severity === 'critical').length,
      soon: actionable.filter((i) => i.severity === 'soon' || (i.coverDays !== null && i.coverDays < 7)).length,
      low: actionable.filter((i) => i.coverDays !== null && i.coverDays < 30 && i.severity !== 'out').length,
      inSupply: allRows.filter((i) => i.openRequest !== null).length,
    };
  }, [allRows]);

  const selectedRows = useMemo(
    () =>
      allRows.filter((item) => {
        if (item.openRequest) return false;
        const line = lines[rowKey(item)];
        return line !== undefined && line.packs > 0;
      }),
    [allRows, lines],
  );

  const selectedBaseUnits = useMemo(
    () =>
      selectedRows.reduce(
        (sum, item) => sum + packsToBase(lines[rowKey(item)]?.packs ?? 0, item.packFactor),
        0,
      ),
    [selectedRows, lines],
  );

  const setPacks = useCallback((item: ShortageItem, packs: number) => {
    const key = rowKey(item);
    setLines((prev) => ({
      ...prev,
      [key]: { packs: Math.max(0, Math.floor(packs || 0)), overrideReason: prev[key]?.overrideReason ?? '' },
    }));
  }, []);

  const setOverrideReason = useCallback((item: ShortageItem, reason: string) => {
    const key = rowKey(item);
    setLines((prev) => ({
      ...prev,
      [key]: { packs: prev[key]?.packs ?? item.packCount, overrideReason: reason },
    }));
  }, []);

  const toggleSelected = useCallback(
    (item: ShortageItem, checked: boolean) => {
      if (item.openRequest) return;
      setPacks(item, checked ? Math.max(1, lines[rowKey(item)]?.packs || item.packCount || 1) : 0);
    },
    [lines, setPacks],
  );

  const manualCandidates = useMemo(() => {
    const termsLower = manualQuery.trim().split(/\s+/).filter((t) => t.length > 0).map((t) => t.toLowerCase());
    if (!termsLower.length) return [];
    const gs1Codes = gs1LookupCodes(manualQuery);
    return catalogItems
      .filter(
        (item) =>
          item.isActive !== false &&
          ((gs1Codes !== null && itemCodes(item).some((code) => gs1Codes.includes(code))) ||
            termsLower.every((term) =>
              item.nameAr.toLowerCase().includes(term) ||
              item.nameEn.toLowerCase().includes(term) ||
              item.barcode.toLowerCase().includes(term) ||
              (item.itemCode ?? '').toLowerCase().includes(term))),
      )
      .slice(0, 20);
  }, [catalogItems, manualQuery]);

  const addManual = useCallback(
    (catalogItem: Item) => {
      const key = catalogItem.id;
      if (allRows.some((r) => rowKey(r) === key)) {
        setManualOpen(false);
        setNotice(tr('That item is already on the shortage list.'));
        return;
      }
      const stockQty = branchBatches
        .filter((b) => b.itemId === catalogItem.id)
        .reduce((sum, b) => sum + b.qtyOnHand, 0);
      const packFactor = Math.max(1, catalogItem.cartonQty ?? catalogItem.pack?.cartonSize ?? 1);
      const manualItem: ShortageItem = {
        itemId: catalogItem.id,
        itemRowId: '',
        itemCode: catalogItem.itemCode ?? null,
        barcode: catalogItem.barcode,
        nameAr: catalogItem.nameAr,
        nameEn: catalogItem.nameEn,
        orderUnit: catalogItem.unit,
        packFactor,
        stockQty,
        expiringQty: 0,
        sellableQty: stockQty,
        qtySold: 0,
        qtyReturned: 0,
        netQty: 0,
        avgDaily: 0,
        coverDays: null,
        targetQty: 0,
        suggestedQty: 0,
        packCount: 0,
        inboundQty: 0,
        openRequest: null,
        reorderLevel: catalogItem.reorderLevel ?? 0,
        maxLevel: catalogItem.maxLevel ?? null,
        severity: stockQty <= 0 ? 'out' : 'ok',
        reasonCode: 'manual',
        abcClass: 'C',
        fsnClass: 'N',
        seasonalFactor: 1,
        isNewItem: true,
        targetCoverDays: 7,
      };
      setManual((prev) => [...prev, manualItem]);
      setLines((prev) => ({
        ...prev,
        [key]: { packs: 1, overrideReason: tr('Manual request') },
      }));
      setManualOpen(false);
      setManualQuery('');
      setNotice(tr('Manual item added. A reason is required for manual lines.'));
    },
    [allRows, branchBatches, tr],
  );

  const openSubmit = useCallback(() => {
    idempotencyKeyRef.current = crypto.randomUUID();
    setSubmitError(null);
    setSubmitOpen(true);
  }, []);

  const submit = useCallback(async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const created = await createReplenishmentRequest({
        idempotencyKey: idempotencyKeyRef.current,
        priority,
        neededBy: neededBy || null,
        notes: notes || null,
        lines: selectedRows.map((item) => ({
          itemId: item.itemId,
          itemRowId: item.itemRowId || undefined,
          requestedQty: lines[rowKey(item)]?.packs ?? 0,
          overrideReason: lines[rowKey(item)]?.overrideReason?.trim() || null,
        })),
      });
      setSubmitOpen(false);
      setLines({});
      setManual([]);
      try {
        localStorage.removeItem(draftKey(branchId));
      } catch {
        // Draft cleanup is cosmetic; the next load re-initializes from the server feed anyway.
      }
      initializedAtRef.current = null;
      setNotice(
        created.duplicate
          ? tr('Request already submitted')
          : `${tr('Request submitted')}: ${created.request.requestNo}`,
      );
      await load();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }, [lines, load, neededBy, notes, priority, selectedRows, branchId, tr]);

  const loadMyRequests = useCallback(async () => {
    setRequestsLoading(true);
    try {
      setMyRequests(await listReplenishmentRequests('all'));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setRequestsLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- opening the dialog fetches the list.
    if (requestsOpen) void loadMyRequests();
  }, [requestsOpen, loadMyRequests]);

  const cancelRequest = useCallback(
    async (id: string) => {
      try {
        await cancelReplenishmentRequest(id);
        setNotice(tr('Request cancelled'));
        await loadMyRequests();
        initializedAtRef.current = null;
        await load();
      } catch (err) {
        setNotice(err instanceof Error ? err.message : String(err));
      }
    },
    [load, loadMyRequests, tr],
  );

  const receiveRequest = useCallback(
    async (id: string) => {
      try {
        await confirmRequestReceipt(id);
        setNotice(tr('Receipt confirmed'));
        await loadMyRequests();
        initializedAtRef.current = null;
        await load();
      } catch (err) {
        setNotice(err instanceof Error ? err.message : String(err));
      }
    },
    [load, loadMyRequests, tr],
  );

  const policy = data?.policy;
  const coverAfterReceipt = (item: ShortageItem) =>
    item.avgDaily > 0 ? (item.sellableQty + item.suggestedQty) / item.avgDaily : null;

  return (
    <Box sx={{ p: 2, pb: 12, maxWidth: 1280, mx: 'auto' }}>
      <Stack direction="row" sx={{ mb: 1, gap: 1, alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <Box>
          <Typography variant="h5" component="h1">
            <T>Shortages &amp; Request</T>
          </Typography>
          {data && (
            <Typography variant="body2" color="text.secondary">
              {data.branch.nameAr} ({data.branch.code}) · {tr('Items running out within')} {policy?.coverDays ?? 30} {tr('days based on the last')} {data.window.days} {tr('days of sales')}
              {data.generatedAt ? ` · ${tr('Updated')} ${new Date(data.generatedAt).toLocaleTimeString()}` : ''}
            </Typography>
          )}
        </Box>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" startIcon={<RefreshIcon />} onClick={() => void load()} disabled={loading}>
            <T>Refresh</T>
          </Button>
          <Button variant="outlined" onClick={() => setRequestsOpen(true)}>
            <T>My Requests</T>
          </Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setManualOpen(true)}>
            <T>Manual Request</T>
          </Button>
        </Stack>
      </Stack>

      {error && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {error} — <T>The shortage feed needs the server. Your saved draft on this device is kept.</T>
        </Alert>
      )}
      {notice && (
        <Alert severity="info" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      )}
      {data?.truncated && (
        <Alert severity="info" sx={{ mb: 2 }}>
          <T>Showing the first 1,000 shortage items. Narrow the search to see the rest.</T>
        </Alert>
      )}
      {lowCoverCount > 0 && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          action={
            <Button color="inherit" size="small" onClick={() => setFilter('critical')}>
              <T>View</T>
            </Button>
          }
        >
          {lowCoverCount} {tr('items at critical cover need attention today')}
        </Alert>
      )}

      <Stack direction="row" spacing={1} useFlexGap sx={{ mb: 2, flexWrap: 'wrap' }} role="group" aria-label={tr('Shortage filters')}>
        {(
          [
            ['all', tr('All'), counts.all],
            ['critical', tr('Critical'), counts.critical],
            ['soon', tr('Within 7 days'), counts.soon],
            ['low', tr('Within 30 days'), counts.low],
            ['out', tr('Out of stock'), counts.out],
            ['inSupply', tr('In supply'), counts.inSupply],
          ] as Array<[ShortageFilter, string, number]>
        ).map(([key, label, count]) => (
          <Chip
            key={key}
            label={`${label} (${count})`}
            color={filter === key ? 'primary' : 'default'}
            variant={filter === key ? 'filled' : 'outlined'}
            onClick={() => setFilter(key)}
          />
        ))}
        <TextField
          size="small"
          placeholder={tr('Search name / barcode / code')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          sx={{ minWidth: 260, marginInlineStart: 'auto' }}
          slotProps={{
            input: {
              startAdornment: <InputAdornment position="start">🔍</InputAdornment>,
            },
          }}
        />
      </Stack>

      {loading && !data ? (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      ) : (
        <TableContainer component={Paper} variant="outlined">
          <Table size="small" aria-label={tr('Branch shortages')}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox" />
                <TableCell><T>Item</T></TableCell>
                <TableCell align="right"><T>Stock</T></TableCell>
                <TableCell align="right"><T>Sold (window)</T></TableCell>
                <TableCell align="right"><T>Daily avg</T></TableCell>
                <TableCell><T>Cover</T></TableCell>
                <TableCell align="right"><T>Suggested</T></TableCell>
                <TableCell align="center"><T>Quantity (packs)</T></TableCell>
                <TableCell />
              </TableRow>
            </TableHead>
            <TableBody>
              {visibleRows.map((item) => {
                const key = rowKey(item);
                const line = lines[key];
                const packs = line?.packs ?? 0;
                const inSupply = item.openRequest !== null;
                const needsReason = !inSupply && packs > 0 && needsOverrideReason(item, packs);
                return (
                  <TableRow key={key} selected={!inSupply && packs > 0} sx={inSupply ? { opacity: 0.65 } : undefined}>
                    <TableCell padding="checkbox">
                      <input
                        type="checkbox"
                        aria-label={`${tr('Select')} ${item.nameEn}`}
                        checked={!inSupply && packs > 0}
                        disabled={inSupply}
                        onChange={(e) => toggleSelected(item, e.target.checked)}
                      />
                    </TableCell>
                    <TableCell>
                      <Stack direction="row" spacing={1} useFlexGap sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>
                          {item.nameAr}
                        </Typography>
                        <Chip size="small" label={item.severity} color={SEVERITY_COLOR[item.severity]} variant="outlined" />
                        {inSupply && (
                          <Chip
                            size="small"
                            color="success"
                            label={`${tr('In supply')} · ${item.openRequest?.requestNo ?? ''}`}
                          />
                        )}
                        {item.reasonCode === 'manual' && !inSupply && (
                          <Chip size="small" label={tr('Manual')} variant="outlined" />
                        )}
                      </Stack>
                      <Typography variant="caption" color="text.secondary">
                        {item.nameEn} · {item.barcode}
                        {item.itemCode ? ` · ${item.itemCode}` : ''}
                      </Typography>
                    </TableCell>
                    <TableCell align="right">
                      {formatQty(item.sellableQty)}
                      {item.expiringQty > 0 && (
                        <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
                          {tr('of')} {formatQty(item.stockQty)} ({formatQty(item.expiringQty)} {tr('near expiry')})
                        </Typography>
                      )}
                    </TableCell>
                    <TableCell align="right">{formatQty(item.netQty)}</TableCell>
                    <TableCell align="right">{item.avgDaily > 0 ? item.avgDaily.toFixed(1) : '—'}</TableCell>
                    <TableCell sx={{ minWidth: 130 }}>
                      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        <Box
                          sx={{
                            flex: 1,
                            height: 8,
                            borderRadius: 1,
                            bgcolor: 'action.hover',
                            overflow: 'hidden',
                          }}
                          role="img"
                          aria-label={`${tr('Cover')} ${formatCoverDays(item)} ${tr('days')}`}
                        >
                          <Box
                            sx={{
                              width: `${Math.round(coverFraction(item, policy?.coverDays ?? 30) * 100)}%`,
                              height: '100%',
                              bgcolor: item.severity === 'out' || item.severity === 'critical' ? 'error.main' : 'warning.main',
                            }}
                          />
                        </Box>
                        <Typography variant="body2">{formatCoverDays(item)}</Typography>
                      </Stack>
                    </TableCell>
                    <TableCell align="right">
                      {inSupply ? (
                        <Typography variant="body2" color="text.secondary">
                          {formatQty(item.inboundQty)} {tr('incoming')}
                        </Typography>
                      ) : (
                        <>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {formatQty(item.suggestedQty)}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {formatQty(item.packCount)} × {item.orderUnit}
                          </Typography>
                        </>
                      )}
                    </TableCell>
                    <TableCell align="center">
                      {inSupply ? (
                        <Typography variant="caption" color="text.secondary">
                          {tr('Already requested')}
                        </Typography>
                      ) : (
                        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center', justifyContent: 'center' }}>
                          <Button
                            size="small"
                            variant="outlined"
                            aria-label={`${tr('Decrease')} ${item.nameEn}`}
                            onClick={() => setPacks(item, packs - 1)}
                            disabled={packs <= 0}
                          >
                            −
                          </Button>
                          <TextField
                            size="small"
                            type="number"
                            value={packs === 0 ? '' : packs}
                            placeholder="0"
                            slotProps={{ htmlInput: { min: 0, step: 1, 'aria-label': tr('Quantity in packs') } }}                            onChange={(e) => setPacks(item, Number(e.target.value))}
                            sx={{ width: 84 }}
                          />
                          <Button
                            size="small"
                            variant="outlined"
                            aria-label={`${tr('Increase')} ${item.nameEn}`}
                            onClick={() => setPacks(item, packs + 1)}
                          >
                            +
                          </Button>
                          <Typography variant="caption" color="text.secondary" sx={{ minWidth: 90 }}>
                            = {formatQty(packsToBase(packs, item.packFactor))} {item.orderUnit} ({formatQty(packsToBase(packs, item.packFactor))})
                          </Typography>
                          {needsReason && (
                            <Chip size="small" color="warning" label={tr('Reason required')} />
                          )}
                        </Stack>
                      )}
                    </TableCell>
                    <TableCell>
                      <IconButton
                        size="small"
                        aria-label={tr('Why this quantity?')}
                        title={tr('Why this quantity?')}
                        onClick={() => setWhyItem(item)}
                      >
                        <InfoOutlinedIcon fontSize="small" />
                      </IconButton>
                    </TableCell>
                  </TableRow>
                );
              })}
              {visibleRows.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} align="center" sx={{ py: 4 }}>
                    <Typography color="text.secondary">
                      {loading ? tr('Loading shortages…') : tr('No items match this filter.')}
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      <Drawer anchor="left" open={whyItem !== null} onClose={() => setWhyItem(null)}>
        <Box sx={{ width: 400, p: 2 }}>
          {whyItem && (
            <>
              <Typography variant="h6" gutterBottom>
                {tr('Why this quantity?')}
              </Typography>
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                {whyItem.nameAr}
              </Typography>
              <Typography variant="body2" color="text.secondary" gutterBottom>
                {whyItem.nameEn} · {whyItem.barcode}
              </Typography>
              <Stack spacing={1} sx={{ mt: 2 }}>
                <Typography variant="body2">
                  {tr('Sold in window')}: {formatQty(whyItem.qtySold)} · {tr('Returns')}: {formatQty(whyItem.qtyReturned)} · {tr('Net')}: {formatQty(whyItem.netQty)}
                </Typography>
                <Typography variant="body2">
                  {tr('Daily average')}: {whyItem.avgDaily.toFixed(2)}
                </Typography>
                <Typography variant="body2">
                  {tr('Sellable stock')}: {formatQty(whyItem.sellableQty)} {tr('of')} {formatQty(whyItem.stockQty)}
                  {whyItem.expiringQty > 0 ? ` (${formatQty(whyItem.expiringQty)} ${tr('near expiry excluded')})` : ''}
                </Typography>
                <Typography variant="body2">
                  {tr('Incoming (open request)')}: {formatQty(whyItem.inboundQty)}
                  {whyItem.openRequest ? ` — ${whyItem.openRequest.requestNo} (${whyItem.openRequest.status})` : ''}
                </Typography>
                {policy && (
                  <Typography variant="body2">
                    {tr('Safety stock')}: {policy.safetyDays} {tr('days')} · {tr('Cover target')}: {policy.coverDays} {tr('days')} · {tr('Target')}: {formatQty(Math.round(whyItem.targetQty))}
                  </Typography>
                )}
                <Typography variant="body2">
                  {tr('Suggested')}: {formatQty(whyItem.suggestedQty)}
                  {whyItem.packFactor > 1 ? ` (${formatQty(whyItem.packCount)} × ${whyItem.orderUnit} × ${whyItem.packFactor})` : ''}
                </Typography>
                <Typography variant="body2">
                  {tr('Cover now')}: {formatCoverDays(whyItem)} {tr('days')}
                  {coverAfterReceipt(whyItem) !== null
                    ? ` · ${tr('Cover after receipt')}: ${coverAfterReceipt(whyItem)?.toFixed(1)} ${tr('days')}`
                    : ''}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {tr('Reason')}: {whyItem.reasonCode}
                  {whyItem.reorderLevel > 0 ? ` · ${tr('Reorder level')}: ${formatQty(whyItem.reorderLevel)}` : ''}
                  {whyItem.maxLevel !== null ? ` · ${tr('Max level')}: ${formatQty(whyItem.maxLevel)}` : ''}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  ABC {whyItem.abcClass} · FSN {whyItem.fsnClass} · {tr('Seasonal factor')}{' '}
                  {whyItem.seasonalFactor.toFixed(2)} · {tr('Target cover')} {whyItem.targetCoverDays}d
                  {whyItem.isNewItem ? ` · ${tr('New item — manual estimate')}` : ''}
                </Typography>
              </Stack>
              <Button sx={{ mt: 2 }} onClick={() => setWhyItem(null)}>
                <T>Close</T>
              </Button>
            </>
          )}
        </Box>
      </Drawer>

      <Dialog open={manualOpen} onClose={() => setManualOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          <T>Manual Request</T>
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            <T>Add an item that has no sales suggestion (new or slow-moving). A reason is required for manual lines.</T>
          </Typography>
          <TextField
            autoFocus
            fullWidth
            label={tr('Search name / barcode / code')}
            value={manualQuery}
            onChange={(e) => setManualQuery(e.target.value)}
          />
          <Stack sx={{ mt: 2 }} spacing={1}>
            {manualCandidates.map((item) => (
              <Button
                key={item.id}
                variant="outlined"
                onClick={() => addManual(item)}
                sx={{ justifyContent: 'flex-start', textTransform: 'none' }}
              >
                {item.nameAr} — {item.nameEn} ({item.barcode})
              </Button>
            ))}
            {manualQuery.trim() && manualCandidates.length === 0 && (
              <Typography color="text.secondary">
                <T>No catalogue item matches this search.</T>
              </Typography>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setManualOpen(false)}>
            <T>Cancel</T>
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={submitOpen} onClose={() => !submitting && setSubmitOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>
          <T>Review Request</T>
        </DialogTitle>
        <DialogContent>
          {submitError && (
            <Alert severity="error" sx={{ mb: 2 }}>
              {submitError}
            </Alert>
          )}
          <Stack spacing={1} sx={{ mb: 2 }}>
            {selectedRows.map((item) => {
              const line = lines[rowKey(item)];
              const packs = line?.packs ?? 0;
              const needsReason = needsOverrideReason(item, packs);
              return (
                <Box key={rowKey(item)}>
                  <Typography variant="body2">
                    {item.nameAr} — {formatQty(packs)} × {item.orderUnit} ({formatQty(packsToBase(packs, item.packFactor))})
                    {item.suggestedQty > 0 ? ` · ${tr('Suggested')}: ${formatQty(item.suggestedQty)}` : ` · ${tr('Manual')}`}
                  </Typography>
                  {needsReason && (
                    <TextField
                      fullWidth
                      size="small"
                      required
                      sx={{ mt: 0.5 }}
                      label={tr('Reason for this quantity')}
                      value={line?.overrideReason ?? ''}
                      onChange={(e) => setOverrideReason(item, e.target.value)}
                    />
                  )}
                </Box>
              );
            })}
          </Stack>
          <Stack spacing={2}>
            <TextField
              select
              label={tr('Priority')}
              value={priority}
              onChange={(e) => setPriority(e.target.value as ReplenishmentPriority)}
            >
              <MenuItem value="normal">{tr('Normal')}</MenuItem>
              <MenuItem value="urgent">{tr('Urgent')}</MenuItem>
              <MenuItem value="critical">{tr('Critical')}</MenuItem>
            </TextField>
            <TextField
              type="date"
              label={tr('Needed by')}
              slotProps={{ inputLabel: { shrink: true } }}
              value={neededBy}
              onChange={(e) => setNeededBy(e.target.value)}
            />
            <TextField
              multiline
              minRows={2}
              label={tr('Notes (optional)')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSubmitOpen(false)} disabled={submitting}>
            <T>Cancel</T>
          </Button>
          <Button
            variant="contained"
            startIcon={submitting ? <CircularProgress size={16} /> : <CheckIcon />}
            disabled={
              submitting ||
              selectedRows.length === 0 ||
              selectedRows.some(
                (item) =>
                  needsOverrideReason(item, lines[rowKey(item)]?.packs ?? 0) &&
                  !(lines[rowKey(item)]?.overrideReason ?? '').trim(),
              )
            }
            onClick={() => void submit()}
          >
            <T>Submit Request</T>
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={requestsOpen} onClose={() => setRequestsOpen(false)} fullWidth maxWidth="md">
        <DialogTitle>
          <T>My Requests</T>
        </DialogTitle>
        <DialogContent>
          {requestsLoading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
              <CircularProgress />
            </Box>
          ) : myRequests.length === 0 ? (
            <Typography color="text.secondary">
              <T>No requests yet.</T>
            </Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Request No.</T></TableCell>
                    <TableCell><T>Status</T></TableCell>
                    <TableCell><T>Priority</T></TableCell>
                    <TableCell align="right"><T>Lines</T></TableCell>
                    <TableCell align="right"><T>Units</T></TableCell>
                    <TableCell><T>Submitted</T></TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {myRequests.map((request) => (
                    <TableRow key={request.id}>
                      <TableCell>{request.requestNo}</TableCell>
                      <TableCell>
                        <Chip size="small" label={request.status} color={STATUS_COLOR[request.status]} variant="outlined" />
                      </TableCell>
                      <TableCell>{request.priority}</TableCell>
                      <TableCell align="right">{request.lineCount}</TableCell>
                      <TableCell align="right">{formatQty(request.totalBaseQty)}</TableCell>
                      <TableCell>{new Date(request.submittedAt).toLocaleString()}</TableCell>
                      <TableCell>
                        {request.status === 'submitted' && (
                          <Button size="small" color="error" onClick={() => void cancelRequest(request.id)}>
                            <T>Cancel</T>
                          </Button>
                        )}
                        {['allocated', 'approved', 'partially_approved'].includes(request.status) && (
                          <Button size="small" variant="outlined" color="success" onClick={() => void receiveRequest(request.id)}>
                            <T>Confirm Receipt</T>
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRequestsOpen(false)}>
            <T>Close</T>
          </Button>
        </DialogActions>
      </Dialog>

      <Paper
        elevation={3}
        sx={{
          position: 'fixed',
          bottom: 0,
          insetInlineStart: 236,
          insetInlineEnd: 0,
          zIndex: 1100,
          px: 2,
          py: 1.5,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 2,
          flexWrap: 'wrap',
        }}
      >
        <Typography variant="body2">
          {tr('Selected')} {selectedRows.length} {tr('items')} · {formatQty(selectedBaseUnits)} {tr('units')}
        </Typography>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="caption" color="text.secondary">
            <T>Draft saved automatically on this device</T>
          </Typography>
          <Button variant="contained" disabled={selectedRows.length === 0} onClick={openSubmit}>
            {tr('Review Request')} ({selectedRows.length})
          </Button>
        </Stack>
      </Paper>
    </Box>
  );
}
