import { useMemo, useRef, useState } from 'react';
import { Box, Typography, TextField, Table, TableHead, TableRow, TableCell, TableBody, Paper, Chip, Select, MenuItem, Stack } from '@mui/material';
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

import { T, useT } from '../../i18n';
export default function InventoryPage() {
  const tr = useT();
  const setControlledStatus = useCatalogStore((s) => s.setControlledStatus);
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
        termsLower.every((term) => r.item.nameEn.toLowerCase().includes(term) || r.item.nameAr.includes(term) || itemCodes(r.item).some((code) => code.toLowerCase().includes(term)) || (r.item.itemCode ?? '').toLowerCase().includes(term) || (r.item.itemNo !== undefined && String(r.item.itemNo).includes(term)))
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
                  {isExpired(batch.expiryDate) ? (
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
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>
    </Box>
  );
}
