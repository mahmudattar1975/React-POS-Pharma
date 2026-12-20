import { useMemo, useRef, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Typography, TextField,
  Table, TableHead, TableRow, TableCell, TableBody, Paper, Chip, Select, MenuItem, Stack,
} from '@mui/material';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import DeleteForeverOutlinedIcon from '@mui/icons-material/DeleteForeverOutlined';
import { useCatalogStore } from '../../store/catalogStore';
import { useBranchBatches, useBranchReceivingLog } from '../../store/branchSelectors';
import { isExpired, isNearExpiry, daysUntil } from '../../utils/fefo';
import { CONTROLLED_STATUS_LABEL, CONTROLLED_STATUS_OPTIONS } from '../../utils/controlledSubstances';
import type { ControlledStatus } from '../../types/catalog';
import { resolveSalePrice } from '../../utils/pricing';
import { formatPackShort, tabletsPerBox } from '../../utils/packUnits';
import { itemCodes } from '../../utils/itemMaster';
import { gs1LookupCodes } from '../../utils/gs1';
import { formatDiscountPercent, purchaseReturnLineKey } from '../../utils/purchasing';
import { formatQty, formatUnitPrice } from '../../utils/format';
import { useCostCenterStore } from '../../store/costCenterStore';
import { useExpiryActionsStore } from '../../store/expiryActionsStore';
import { useAuthStore } from '../../store/authStore';
import { useSettingsStore } from '../../store/settingsStore';
import type { Batch, Item } from '../../types/catalog';

import { T, useT } from '../../i18n';
export default function InventoryPage() {
  const tr = useT();
  const setControlledStatus = useCatalogStore((s) => s.setControlledStatus);
  const setBatchQuarantined = useCatalogStore((s) => s.setBatchQuarantined);
  const decrementBatch = useCatalogStore((s) => s.decrementBatch);
  const receiveStock = useCatalogStore((s) => s.receiveStock);
  const centers = useCostCenterStore((s) => s.centers);
  const recordAction = useExpiryActionsStore((s) => s.record);
  const currentUser = useAuthStore((s) => s.session?.fullName || s.session?.username || 'Cashier');
  const currentBranchId = useSettingsStore((s) => s.settings.branchId);
  const [actionFor, setActionFor] = useState<{ batch: Batch; item: Item; kind: 'transfer' | 'destroy' } | null>(null);
  const [actionReason, setActionReason] = useState('');
  const [transferTarget, setTransferTarget] = useState('');
  const [actionQty, setActionQty] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  const branchCenters = useMemo(
    () => centers.filter((c) => (c.kind ?? 'branch') === 'branch' && c.id !== currentBranchId),
    [centers, currentBranchId],
  );

  function openAction(batch: Batch, item: Item, kind: 'transfer' | 'destroy') {
    setActionFor({ batch, item, kind });
    setActionReason('');
    setActionQty(String(batch.qtyOnHand));
    setTransferTarget(branchCenters[0]?.id ?? '');
    setActionError(null);
  }

  function confirmAction() {
    if (!actionFor) return;
    const { batch, item, kind } = actionFor;
    const qty = Number(actionQty);
    if (!Number.isFinite(qty) || qty <= 0 || qty > batch.qtyOnHand) {
      setActionError(tr('Enter a quantity between 1 and the batch on-hand quantity.'));
      return;
    }
    if (kind === 'transfer') {
      if (!transferTarget) {
        setActionError(tr('Choose the destination branch.'));
        return;
      }
      // Out of this branch (direct decrement); the destination branch books it on receipt
      // through its own receiving flow - the audit record below is the handover evidence.
      decrementBatch(batch.id, qty);
      recordAction({
        kind: 'transfer', batchId: batch.id, batchNo: batch.batchNo, itemId: item.id,
        itemNameEn: item.nameEn, qty, expiryDate: batch.expiryDate,
        reason: actionReason.trim() || undefined, targetBranchId: transferTarget, actedBy: currentUser,
      });
    } else {
      // Destruction: stock leaves the shelf permanently; the record is the disposal evidence.
      receiveStock({
        itemId: item.id, batchNo: batch.batchNo, expiryDate: batch.expiryDate,
        qty: -qty, purchasePrice: batch.purchasePrice, purchaseDiscountPercent: batch.purchaseDiscountPercent,
        source: 'vendor',
      });
      recordAction({
        kind: 'destroy', batchId: batch.id, batchNo: batch.batchNo, itemId: item.id,
        itemNameEn: item.nameEn, qty, expiryDate: batch.expiryDate,
        reason: actionReason.trim() || undefined, actedBy: currentUser,
      });
    }
    setActionFor(null);
  }

  function toggleQuarantine(batch: Batch, item: Item) {
    const next = !batch.quarantined;
    setBatchQuarantined(batch.id, next);
    recordAction({
      kind: next ? 'quarantine' : 'release',
      batchId: batch.id, batchNo: batch.batchNo, itemId: item.id, itemNameEn: item.nameEn,
      qty: batch.qtyOnHand, expiryDate: batch.expiryDate, actedBy: currentUser,
    });
  }
  const items = useCatalogStore((s) => s.items);
  const batches = useBranchBatches();
  const receivingLog = useBranchReceivingLog();
  const [filter, setFilter] = useState('');
  // Stock history defaults to purchases only: batches received from a supplier (purchase
  // invoices and direct vendor receiving). Batches with no local receiving event - seeded,
  // opening or ERP-synced stock - stay visible so opening stock never vanishes from the expiry
  // watch; only batches received solely as head-office transfers are hidden in this view.
  const [sourceFilter, setSourceFilter] = useState<'purchase' | 'all'>('purchase');
  const inputRef = useRef<HTMLInputElement>(null);

  const purchaseBatchKeys = useMemo(() => {
    const vendorKeys = new Set<string>();
    const headOfficeKeys = new Set<string>();
    for (const event of receivingLog) {
      const key = purchaseReturnLineKey(event.itemId, event.batchNo);
      (event.source === 'vendor' ? vendorKeys : headOfficeKeys).add(key);
    }
    return (itemId: string, batchNo: string) => {
      const key = purchaseReturnLineKey(itemId, batchNo);
      return vendorKeys.has(key) || !headOfficeKeys.has(key);
    };
  }, [receivingLog]);

  // Index items by id once: batches.map + items.find per keystroke was O(batches x items),
  // which freezes this page at real catalogue size. Lookup is O(1) per batch now.
  const itemById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const rows = useMemo(() => {
    const terms = filter.trim().split(/\s+/).filter((t) => t.length > 0);
    const termsLower = terms.map((t) => t.toLowerCase());
    const gs1Codes = gs1LookupCodes(filter);
    return batches
      .map((b) => ({ batch: b, item: itemById.get(b.itemId)! }))
      .filter((r) => r.item && (sourceFilter === 'all' || purchaseBatchKeys(r.batch.itemId, r.batch.batchNo)) && (
        // GS1 scan resolves by GTIN; otherwise multi-term "AND" over nameEn/nameAr/codes
        (gs1Codes !== null && itemCodes(r.item).some((code) => gs1Codes.includes(code))) ||
        termsLower.every((term) => r.item.nameEn.toLowerCase().includes(term) || r.item.nameAr.includes(term) || r.batch.batchNo.toLowerCase().includes(term) || itemCodes(r.item).some((code) => code.toLowerCase().includes(term)) || (r.item.itemCode ?? '').toLowerCase().includes(term) || (r.item.itemNo !== undefined && String(r.item.itemNo).includes(term)))
      ))
      .sort((a, b) => {
        if (a.batch.expiryDate === null && b.batch.expiryDate === null) return 0;
        if (a.batch.expiryDate === null) return 1;
        if (b.batch.expiryDate === null) return -1;
        return a.batch.expiryDate.localeCompare(b.batch.expiryDate);
      });
  }, [batches, itemById, filter, sourceFilter, purchaseBatchKeys]);

  const nearExpiryCount = rows.filter((r) => isNearExpiry(r.batch.expiryDate) && r.batch.qtyOnHand > 0).length;

  return (
    <Box>
      {nearExpiryCount > 0 && (
        <Chip
          color="warning"
          sx={{ mb: 2 }}
          label={`${nearExpiryCount}${tr(" batch(es) expiring within 60 days")}`}
        />
      )}
      <Stack direction="row" spacing={1.5} sx={{ mb: 2, alignItems: 'flex-start' }}>
        <TextField
          inputRef={inputRef}
          autoFocus
          fullWidth
          label={tr('Scan barcode or type item name / SKU')}
          size="small"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        />
        <Select
          size="small"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as 'purchase' | 'all')}
          inputProps={{ 'aria-label': 'Source' }}
          sx={{ minWidth: 170 }}
        >
          <MenuItem value="purchase"><T>Purchases only</T></MenuItem>
          <MenuItem value="all"><T>All batches</T></MenuItem>
        </Select>
      </Stack>
      {sourceFilter === 'purchase' && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
          <T>Showing batches received from purchases. Head-office transfers are hidden — switch Source to All batches to see them.</T>
        </Typography>
      )}
      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Item</T></TableCell>
              <TableCell><T>Batch No.</T></TableCell>
              <TableCell><T>Expiry Date</T></TableCell>
              <TableCell align="right"><T>Qty on Hand</T></TableCell>
              <TableCell align="right"><T>Purchase Price</T></TableCell>
              <TableCell align="right"><T>Discount</T></TableCell>
              <TableCell align="right"><T>Cost Price</T></TableCell>
              <TableCell align="right"><T>Sales Price</T></TableCell>
              <TableCell><T>Controlled</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.map(({ batch, item }) => (
              <TableRow key={batch.id} hover>
                <TableCell>
                  <Typography variant="body2">{item.nameEn}</Typography>
                  <Typography variant="caption" color="text.secondary">{item.nameAr} · {itemCodes(item).join(' / ')}</Typography>
                </TableCell>
                <TableCell>{batch.batchNo}</TableCell>
                <TableCell>{batch.expiryDate ?? '—'}</TableCell>
                <TableCell align="right">
                  {item.pack ? (
                    <>
                      <Typography variant="body2">{formatPackShort(item.pack, batch.qtyOnHand)}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {formatQty(batch.qtyOnHand)} <T>tablets</T>
                      </Typography>
                    </>
                  ) : (
                    batch.qtyOnHand
                  )}
                </TableCell>
                <TableCell align="right">{formatUnitPrice(batch.purchasePrice ?? 0)}</TableCell>
                <TableCell align="right">{batch.purchaseDiscountPercent ? formatDiscountPercent(batch.purchaseDiscountPercent) : '—'}</TableCell>
                <TableCell align="right">
                  {formatUnitPrice(batch.costPrice ?? 0)}
                  {item.pack && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      <T>per tablet</T>
                    </Typography>
                  )}
                </TableCell>
                <TableCell align="right">
                  {formatUnitPrice(resolveSalePrice(item, batch))}
                  {item.pack && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      <T>box ·</T> {formatUnitPrice(item.basePrice / tabletsPerBox(item.pack))}<T>/tab</T>
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  <Select
                    size="small"
                    displayEmpty
                    inputProps={{ 'aria-label': `Controlled status for ${item.nameEn}` }}
                    value={item.controlledStatus ?? ''}
                    onChange={(e) => setControlledStatus(item.id, (e.target.value as ControlledStatus) || undefined)}
                    sx={{ minWidth: 160, fontSize: 13 }}
                  >
                    <MenuItem value=""><T>None</T></MenuItem>
                    {CONTROLLED_STATUS_OPTIONS.map((s) => (
                      <MenuItem key={s} value={s}>{tr(CONTROLLED_STATUS_LABEL[s])}</MenuItem>
                    ))}
                  </Select>
                </TableCell>
                <TableCell>
                  {batch.quarantined ? (
                    <Chip size="small" color="error" variant="outlined" label={tr('Quarantined')} />
                  ) : isExpired(batch.expiryDate) ? (
                    <Chip size="small" color="error" label={tr('Expired')} />
                  ) : isNearExpiry(batch.expiryDate) ? (
                    <Chip size="small" color="warning" label={`${daysUntil(batch.expiryDate)}${tr("d left")}`} />
                  ) : batch.expiryDate === null ? (
                    <Chip size="small" variant="outlined" label={tr('No expiry')} />
                  ) : batch.qtyOnHand <= item.reorderLevel ? (
                    <Chip size="small" color="info" label={tr('Reorder soon')} />
                  ) : (
                    <Chip size="small" label={tr('OK')} />
                  )}
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  <IconButton
                    size="small"
                    aria-label={`${batch.quarantined ? tr('Release quarantine') : tr('Quarantine batch')} ${item.nameEn} ${batch.batchNo}`}
                    title={batch.quarantined ? tr('Release quarantine') : tr('Quarantine batch')}
                    onClick={() => toggleQuarantine(batch, item)}
                  >
                    {batch.quarantined
                      ? <LockOpenOutlinedIcon fontSize="small" />
                      : <BlockOutlinedIcon fontSize="small" />}
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={`${tr('Transfer batch')} ${item.nameEn} ${batch.batchNo}`}
                    title={tr('Transfer to another branch')}
                    disabled={batch.qtyOnHand <= 0}
                    onClick={() => openAction(batch, item, 'transfer')}
                  >
                    <SwapHorizOutlinedIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    aria-label={`${tr('Destroy batch')} ${item.nameEn} ${batch.batchNo}`}
                    title={tr('Destroy expired stock')}
                    color="error"
                    disabled={batch.qtyOnHand <= 0}
                    onClick={() => openAction(batch, item, 'destroy')}
                  >
                    <DeleteForeverOutlinedIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={actionFor !== null} onClose={() => setActionFor(null)} fullWidth maxWidth="sm">
        <DialogTitle>
          {actionFor?.kind === 'transfer' ? tr('Transfer batch to another branch') : tr('Destroy expired stock')}
        </DialogTitle>
        <DialogContent>
          {actionError && <Alert severity="error" sx={{ mb: 2 }}>{actionError}</Alert>}
          {actionFor && (
            <Stack spacing={2} sx={{ mt: 0.5 }}>
              <Typography variant="body2">
                {actionFor.item.nameEn} · {tr('Batch')} {actionFor.batch.batchNo}
                {actionFor.batch.expiryDate ? ` · ${tr('Expiry')} ${actionFor.batch.expiryDate}` : ''}
                {' · '}{tr('On hand')}: {formatQty(actionFor.batch.qtyOnHand)}
              </Typography>
              <TextField
                label={tr('Quantity')}
                type="number"
                size="small"
                value={actionQty}
                onChange={(e) => setActionQty(e.target.value)}
                slotProps={{ htmlInput: { min: 0, step: 1, max: actionFor.batch.qtyOnHand } }}
                fullWidth
              />
              {actionFor.kind === 'transfer' && (
                <TextField
                  select
                  size="small"
                  label={tr('Destination branch')}
                  value={transferTarget}
                  onChange={(e) => setTransferTarget(e.target.value)}
                  fullWidth
                >
                  {branchCenters.map((c) => (
                    <MenuItem key={c.id} value={c.id}>{c.nameEn || c.nameAr}</MenuItem>
                  ))}
                </TextField>
              )}
              <TextField
                label={tr('Reason')}
                size="small"
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
                placeholder={actionFor.kind === 'transfer' ? tr('e.g. slow-moving stock') : tr('e.g. expired, disposal certificate #12')}
                fullWidth
              />
              <Typography variant="caption" color="text.secondary">
                {actionFor.kind === 'transfer'
                  ? tr('Stock leaves this branch now; the destination branch books it on receipt.')
                  : tr('Stock is removed permanently and recorded in the expiry action log.')}
              </Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setActionFor(null)}><T>Cancel</T></Button>
          <Button
            variant="contained"
            color={actionFor?.kind === 'destroy' ? 'error' : 'primary'}
            onClick={confirmAction}
          >
            {actionFor?.kind === 'transfer' ? tr('Transfer') : tr('Destroy')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
