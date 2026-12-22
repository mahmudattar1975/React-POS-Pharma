// Item Master - the catalogue maintenance screen that sits beside Inventory & Expiry. Modelled on
// the legacy PowerBuilder window `w_scrn_stock_data` (phstock.pbl, "بيانات المخزون"): add / modify /
// delete an item, search by number/name/barcode, and read the same stock figures (balance, order
// limit, max limit, purchase/sales movement totals) the old screen showed.
//
// Unlike the legacy screen, the balance and movement totals are never stored on the item - they are
// derived from Batch rows and the receiving/sales logs on every render, so the master page can't
// drift away from what is physically on the shelf.
import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText,
  DialogTitle, IconButton, MenuItem, Paper, Select, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TablePagination, TableRow, Tab, Tabs, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import SearchIcon from '@mui/icons-material/Search';
import SyncIcon from '@mui/icons-material/Sync';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import UploadFileIcon from '@mui/icons-material/UploadFile';
import { useCatalogStore } from '../../store/catalogStore';
import { useBranchBatches, useBranchReceivingLog, useBranchSales } from '../../store/branchSelectors';
import { usePurchasingStore } from '../../store/purchasingStore';
import { useManufacturerStore } from '../../store/manufacturerStore';
import { useItemCategoryStore } from '../../store/itemCategoryStore';
import { useUnitStore } from '../../store/unitStore';
import { useLocationStore } from '../../store/locationStore';
import { useBrandStore } from '../../store/brandStore';
import { useDosageStore } from '../../store/dosageStore';
import { masterTabsSx, masterTabSx } from '../common/tabStyles';
import type { Item } from '../../types/catalog';
import { itemCodes, itemMovementTotals, itemNumberOf, nextItemNumber } from '../../utils/itemMaster';
import { gs1LookupCodes } from '../../utils/gs1';
import { buildDosageText } from '../../utils/dosages';
import { manufacturerItemKeys } from '../../utils/manufacturers';
import { formatPackShort } from '../../utils/packUnits';
import { CONTROLLED_STATUS_LABEL } from '../../utils/controlledSubstances';
import { formatMoney, formatQty } from '../../utils/format';
import { syncSharedCatalog } from '../../utils/catalogSync';
import { usePendingSyncStore } from '../../store/pendingSyncStore';
import { importItems } from '../../api/itemImportApi';
import { importedRecordToItem, itemToImportPayload } from '../../utils/itemImport';
import ItemMasterFormDialog from './ItemMasterFormDialog';
import PurchaseBarcodeLabelsDialog from '../Purchasing/PurchaseBarcodeLabelsDialog';
import ItemImportDialog from './ItemImportDialog';
import ItemMastersPage from './ItemMastersPage';

import { T, useT } from '../../i18n';
type StatusFilter = 'all' | 'active' | 'inactive';

// Grouping the movement logs by item once per data change turns the per-row totals from
// O(items x movements) into O(items + movements). Without it a search keystroke re-scanned every
// batch/sale line for all 6,900+ RATEEL rows.
function groupByItem<T extends { itemId: string }>(rows: T[]): Map<string, T[]> {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const list = grouped.get(row.itemId);
    if (list) list.push(row);
    else grouped.set(row.itemId, [row]);
  }
  return grouped;
}

const EMPTY_ROWS: never[] = [];

export default function ItemMasterPage() {
  const tr = useT();
  const items = useCatalogStore((s) => s.items);
  const batches = useBranchBatches();
  const receivingLog = useBranchReceivingLog();
  const convertStockToBase = useCatalogStore((s) => s.convertStockToBase);
  const deleteItem = useCatalogStore((s) => s.deleteItem);
  const upsertImportedItems = useCatalogStore((s) => s.upsertImportedItems);
  const pendingItemSyncCount = usePendingSyncStore((s) => s.queue.filter((q) => q.kind === 'item').length);
  const [savingItem, setSavingItem] = useState(false);
  const invoices = useBranchSales();
  const vendors = usePurchasingStore((s) => s.vendors);
  const manufacturers = useManufacturerStore((s) => s.manufacturers);
  const itemCategories = useItemCategoryStore((s) => s.categories);
  const units = useUnitStore((s) => s.units);
  const locations = useLocationStore((s) => s.locations);
  const brands = useBrandStore((s) => s.brands);
  const dosages = useDosageStore((s) => s.dosages);

  const [view, setView] = useState<'items' | 'masters'>('items');
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  // Filtering + re-rendering the catalogue takes longer than a keystroke. Deferring the table update
  // lets the search box and the rest of the page react immediately while React schedules the new
  // row set at a lower priority (and can abandon an intermediate result if typing continues).
  const deferredFilter = useDeferredValue(filter);
  const deferredStatusFilter = useDeferredValue(statusFilter);
  const [dialog, setDialog] = useState<{ open: boolean; item: Item | null }>({ open: false, item: null });
  // Shelf labels for one item (same dialog as purchase invoices); the default count is the
  // item's total on-hand in this branch, computed from the same totals the table shows.
  const [labelItem, setLabelItem] = useState<Item | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Item | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncNotice, setSyncNotice] = useState<{ severity: 'success' | 'warning' | 'error'; message: string } | null>(null);
  // Rendering every catalogue row is what made this screen crawl once the RATEEL master arrived
  // (6,900+ MUI rows). Paginate the DOM while the filter still runs over the full catalogue.
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(50);

  const saleLines = useMemo(() => invoices.flatMap((inv) => inv.lines), [invoices]);

  // Lookup maps replace per-item `.find()` calls. With 6,900 items a single keystroke used to make
  // ~2M vendor/manufacturer/dosage comparisons before the table even started rendering.
  const manufacturerNamesByKey = useMemo(() => {
    const names = new Map<string, string>();
    for (const company of manufacturers) {
      for (const key of manufacturerItemKeys(company)) {
        names.set(key.trim().toLowerCase(), company.nameEn);
      }
    }
    return names;
  }, [manufacturers]);

  const vendorNamesByNo = useMemo(
    () => new Map(vendors.map((vendor) => [vendor.vendorNo, vendor.nameEn])),
    [vendors],
  );

  const dosageById = useMemo(() => new Map(dosages.map((dosage) => [dosage.id, dosage])), [dosages]);

  // Build the searchable text for each item once per catalogue/master change, not once per
  // keystroke. The filter then only does a substring test.
  const searchTextByItem = useMemo(() => {
    const index = new Map<string, string>();
    for (const item of items) {
      // Directions are searchable too: "after food", "5 days" or an Arabic phrase should find the
      // products whose linked instructions say it.
      const dosageText = (item.dosageIds ?? [])
        .map((id) => {
          const dosage = dosageById.get(id);
          if (!dosage) return '';
          const text = buildDosageText(dosage);
          return `${text.textEn} ${text.textAr}`;
        })
        .join(' ');
      const manufacturerName = item.manufacturerNo
        ? manufacturerNamesByKey.get(item.manufacturerNo.trim().toLowerCase()) ?? item.manufacturerNo
        : '';
      const vendorName = item.vendorNo ? vendorNamesByNo.get(item.vendorNo) ?? item.vendorNo : '';
      index.set(
        item.id,
        [
          item.nameEn, item.nameAr, ...itemCodes(item), item.itemCode ?? '', item.scientificName ?? '',
          item.category, item.manufacturerNo ?? '', manufacturerName,
          String(itemNumberOf(item) ?? ''), vendorName, dosageText,
        ]
          .join(' ')
          .toLowerCase(),
      );
    }
    return index;
  }, [items, dosageById, manufacturerNamesByKey, vendorNamesByNo]);

  // Group the movement logs by item once and compute each row's totals once per data change. The
  // old code re-filtered every batch, receiving row and sale line for every item on every render.
  const movementByItem = useMemo(
    () => ({
      batches: groupByItem(batches),
      received: groupByItem(receivingLog),
      sales: groupByItem(saleLines),
    }),
    [batches, receivingLog, saleLines],
  );

  const totalsByItem = useMemo(() => {
    const totals = new Map<string, ReturnType<typeof itemMovementTotals>>();
    for (const item of items) {
      totals.set(
        item.id,
        itemMovementTotals(
          item,
          movementByItem.batches.get(item.id) ?? EMPTY_ROWS,
          movementByItem.received.get(item.id) ?? EMPTY_ROWS,
          movementByItem.sales.get(item.id) ?? EMPTY_ROWS,
        ),
      );
    }
    return totals;
  }, [items, movementByItem]);

  // Sort keys precomputed once per catalogue change: running itemNumberOf (regex) and
  // localeCompare inside the comparator cost ~100k calls per keystroke at real scale.
  const itemNoById = useMemo(() => {
    const m = new Map<string, number | undefined>();
    for (const item of items) m.set(item.id, itemNumberOf(item));
    return m;
  }, [items]);

  const rows = useMemo(() => {
    const terms = deferredFilter.trim().split(/\s+/).filter((t) => t.length > 0);
    const q = terms.length > 0 ? deferredFilter.trim() : '';
    const qLower = q.toLowerCase();
    const termsLower = terms.map((t) => t.toLowerCase());
    const gs1Codes = gs1LookupCodes(deferredFilter);
    const matched: Array<{
      item: Item;
      itemNo: number | undefined;
      totals: ReturnType<typeof itemMovementTotals>;
    }> = [];
    for (const item of items) {
      if (deferredStatusFilter === 'active' && item.isActive === false) continue;
      if (deferredStatusFilter === 'inactive' && item.isActive !== false) continue;
      // GS1 DataMatrix scan: resolve by GTIN candidates regardless of the text terms.
      if (gs1Codes !== null) {
        if (!itemCodes(item).some((code) => gs1Codes.includes(code))) continue;
      } else if (terms.length === 1) {
        if (!((searchTextByItem.get(item.id) ?? '').includes(qLower))) continue;
      } else if (terms.length > 1) {
        if (!termsLower.every((term) => (searchTextByItem.get(item.id) ?? '').includes(term))) continue;
      }
      matched.push({ item, itemNo: itemNoById.get(item.id), totals: totalsByItem.get(item.id)! });
    }
    matched.sort(
      (a, b) =>
        (a.itemNo ?? Number.MAX_SAFE_INTEGER) - (b.itemNo ?? Number.MAX_SAFE_INTEGER) ||
        (a.item.nameEn < b.item.nameEn ? -1 : a.item.nameEn > b.item.nameEn ? 1 : 0)
    );
    return matched;
  }, [items, deferredFilter, deferredStatusFilter, searchTextByItem, totalsByItem, itemNoById]);

  const pageCount = Math.max(1, Math.ceil(rows.length / rowsPerPage));
  const safePage = Math.min(page, pageCount - 1);
  const visibleRows = useMemo(
    () => rows.slice(safePage * rowsPerPage, safePage * rowsPerPage + rowsPerPage),
    [rows, safePage, rowsPerPage],
  );

  const activeCount = useMemo(() => items.filter((i) => i.isActive !== false).length, [items]);
  // Same header as the company master: the last local item number in use and the number a new
  // item will receive. ERP imports keep their own XPH key (e.g. 101682) and are deliberately
  // excluded here, matching nextItemNumber() so the two numbers always continue one sequence.
  const { nextNumber, lastNumber } = useMemo(
    () => ({
      nextNumber: nextItemNumber(items),
      lastNumber: items.reduce(
        (max, item) => (item.id.startsWith('erp-') ? max : Math.max(max, itemNumberOf(item) ?? 0)),
        0
      ),
    }),
    [items],
  );
  const lowStockCount = useMemo(
    () => rows.filter((r) => r.totals.onHandQty <= r.item.reorderLevel).length,
    [rows]
  );

  function openCreate() {
    setSaveError(null);
    setDialog({ open: true, item: null });
  }

  const openEdit = useCallback((item: Item) => {
    setSaveError(null);
    setDialog({ open: true, item });
  }, []);

  const requestDelete = useCallback((item: Item) => {
    setDeleteError(null);
    setDeleteTarget(item);
  }, []);

  // Pull the shared SQL catalogue into this terminal on demand. The boot sync runs only once per app
  // start, so a row added/imported straight into dotnet_pos.dbo.items would otherwise stay invisible
  // in this open tab until a reload. A failed sync is reported here and never blocks the till.
  async function syncFromServer() {
    setSyncing(true);
    setSyncNotice(null);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15_000);
    try {
      const count = await syncSharedCatalog(controller.signal);
      setSyncNotice(
        count === null
          ? { severity: 'success', message: tr('Catalogue is already up to date.') }
          : count === 0
            ? { severity: 'warning', message: tr('The server returned no items.') }
            : { severity: 'success', message: `${tr('Synced items from the server')}: ${count}` },
      );
    } catch (err) {
      setSyncNotice({
        severity: 'error',
        message: `${tr('Could not sync from the server')}: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      clearTimeout(timeout);
      setSyncing(false);
    }
  }

  // Save exactly like an Excel import row: the row goes through the import writer at save
  // time (SQL validation, identity resolution, alias replacement, legacy master sync), the
  // returned row is adopted locally, and any server error keeps the dialog open with the
  // message while the local catalogue stays untouched. This replaces the old local-only
  // save, under which extra barcodes edited here never reached dbo.ItemBarcodes.
  async function save(input: Omit<Item, 'id' | 'itemNo'>, stockFactor?: number) {
    if (savingItem) return;
    setSavingItem(true);
    setSaveError(null);
    try {
      const payloadItem: Item = {
        ...input,
        id: dialog.item?.id ?? '',
        itemNo: dialog.item?.itemNo,
      };
      const response = await importItems([itemToImportPayload(payloadItem, dialog.item?.id)]);
      const imported = response.items[0];
      if (!imported) throw new Error(tr('The server returned no saved item.'));
      const adopted = importedRecordToItem(imported);
      upsertImportedItems([adopted]);
      // Adoption unions alias lists and takes the import result's isActive=true; a form save
      // carries the full alias list plus the branch-local Active flag, so restore exactly
      // those two from the form input after adoption. The pack ladder follows the same rule:
      // the form value (present ladder or an explicit clear) is authoritative locally.
      useCatalogStore.setState((s) => ({
        items: s.items.map((i) => (i.id === adopted.id
          ? {
            ...i, barcodes: [...(adopted.barcodes ?? [])], isActive: input.isActive ?? i.isActive,
            scientificMaterials: input.scientificMaterials ?? i.scientificMaterials,
            // Not `?? i.pack`: a blanked ladder must clear locally too, and spreading an
            // explicit undefined below does exactly that.
            pack: input.pack,
          }
          : i)),
      }));
      // Enabling a ladder converts the item to tablet stock: the batches must follow, otherwise
      // "138 strips" would be re-read as 138 tablets. Runs after the item row exists with its pack.
      if (dialog.item && stockFactor && stockFactor > 1) convertStockToBase(adopted.id, stockFactor, input.pack);
      setDialog({ open: false, item: null });
    } catch (err) {
      // Server validation/conflict errors surface here; the dialog stays open so the user can
      // correct the value rather than losing the rest of the form.
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingItem(false);
    }
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    try {
      deleteItem(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteError(null);
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Box>
      {/* Second level inside /items: the catalogue and the four master tables behind its dropdowns. */}
      <Tabs
        value={view}
        onChange={(_, value: 'items' | 'masters') => { setView(value); setSaveError(null); }}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={masterTabsSx}
      >
        <Tab value="items" label={tr('Items')} aria-label="Items" sx={masterTabSx} />
        <Tab value="masters" label={tr('Masters')} aria-label="Item masters" sx={masterTabSx} />
      </Tabs>
      {view === 'masters' ? (
        <ItemMastersPage />
      ) : (
      <>
      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip
            size="small"
            variant="outlined"
            icon={<Inventory2OutlinedIcon />}
            label={`${items.length} items`}
          />
          <Chip size="small" variant="outlined" color="success" label={`${activeCount} active`} />
          <Chip size="small" variant="outlined" label={`Last number ${lastNumber || '—'}`} />
          <Chip size="small" variant="outlined" color="primary" label={`Next number ${nextNumber}`} />
        </Stack>
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
          <Button
            variant="outlined"
            startIcon={syncing ? <CircularProgress size={16} color="inherit" /> : <SyncIcon />}
            onClick={() => void syncFromServer()}
            disabled={syncing}
            sx={{ whiteSpace: 'nowrap' }}
          >
            {syncing ? <T>Syncing…</T> : <T>Sync from server</T>}
          </Button>
          <Button
            variant="outlined"
            startIcon={<UploadFileIcon />}
            onClick={() => setImportOpen(true)}
            sx={{ whiteSpace: 'nowrap' }}
          >
            <T>Import Excel</T>
          </Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate} sx={{ flexShrink: 0 }}>
            <T>Add Item</T>
          </Button>
        </Stack>
      </Stack>

      {syncNotice && (
        <Alert severity={syncNotice.severity} sx={{ mb: 2 }} onClose={() => setSyncNotice(null)}>
          {syncNotice.message}
        </Alert>
      )}

      {pendingItemSyncCount > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {pendingItemSyncCount} <T>item change(s) waiting to sync to the server (retries automatically).</T>
        </Alert>
      )}

      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
        <T>بيانات المخزون — item number, names, price, pack, stock and movements</T>
      </Typography>

      {lowStockCount > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {lowStockCount} <T>item(s) at or below their reorder level in the current view.</T>
        </Alert>
      )}

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
        <TextField
          fullWidth
          size="small"
          label={tr('Scan barcode or search item no / name / category / manufacturer / vendor')}
          value={filter}
          onChange={(e) => { setFilter(e.target.value); setPage(0); }}
          slotProps={{
            input: {
              startAdornment: <SearchIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} />,
            },
          }}
        />
        <Select
          size="small"
          inputProps={{ 'aria-label': 'Filter items' }}
          value={statusFilter}
          onChange={(e) => { setStatusFilter(e.target.value as StatusFilter); setPage(0); }}
          sx={{ minWidth: 170 }}
        >
          <MenuItem value="all"><T>All items</T></MenuItem>
          <MenuItem value="active"><T>Active only</T></MenuItem>
          <MenuItem value="inactive"><T>Discontinued only</T></MenuItem>
        </Select>
      </Stack>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Item</T></TableCell>
              <TableCell><T>Barcode / GTIN</T></TableCell>
              <TableCell><T>Category / Unit</T></TableCell>
              <TableCell><T>Location</T></TableCell>
              <TableCell align="center"><T>VAT</T></TableCell>
              <TableCell align="right"><T>Sale Price</T></TableCell>
              <TableCell align="right"><T>Balance</T></TableCell>
              <TableCell align="right"><T>Min / Max</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
              <TableCell><T>Status</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={10}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No items match this search. Add an item to start building the master file.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            <ItemRows
              rows={visibleRows}
              manufacturerNamesByKey={manufacturerNamesByKey}
              vendorNamesByNo={vendorNamesByNo}
              onOpenEdit={openEdit}
              onRequestDelete={requestDelete}
              onPrintLabels={(item) => setLabelItem(item)}
            />
          </TableBody>
        </Table>
      </TableContainer>
      <TablePagination
        component="div"
        count={rows.length}
        page={safePage}
        onPageChange={(_, next) => setPage(next)}
        rowsPerPage={rowsPerPage}
        onRowsPerPageChange={(event) => {
          setRowsPerPage(Number(event.target.value));
          setPage(0);
        }}
        rowsPerPageOptions={[25, 50, 100, 250]}
        labelRowsPerPage={tr('Rows per page')}
        labelDisplayedRows={({ from, to, count }) => `${from}–${to} / ${count}`}
      />

      {importOpen && (
        <ItemImportDialog
          open
          items={items}
          onClose={() => setImportOpen(false)}
          onImported={upsertImportedItems}
        />
      )}

      {dialog.open && (
        <ItemMasterFormDialog
          // Remount per row so the form initialises from that item (no setState-in-effect reset).
          key={dialog.item?.id ?? tr("new-item")}
          open
          item={dialog.item}
          items={items}
          itemCategories={itemCategories}
          units={units}
          locations={locations}
          brands={brands}
          vendors={vendors}
          manufacturers={manufacturers}
          batches={batches}
          receivingLog={receivingLog}
          saleLines={saleLines}
          onSave={save}
          onPrintLabels={(it) => setLabelItem(it)}
          onClose={() => setDialog({ open: false, item: null })}
          error={saveError}
          saving={savingItem}
        />
      )}

      <PurchaseBarcodeLabelsDialog
        open={labelItem !== null}
        invoice={null}
        items={items}
        item={labelItem}
        defaultQty={labelItem ? (totalsByItem.get(labelItem.id)?.onHandQty ?? 0) : 0}
        onClose={() => setLabelItem(null)}
      />

      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle><T>Delete item?</T></DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 0.5 }}>
            {deleteError && <Alert severity="error" onClose={() => setDeleteError(null)}>{deleteError}</Alert>}
            <DialogContentText>
              <T>This permanently removes</T> <strong>{deleteTarget?.nameEn}</strong>{' '}
              (#{deleteTarget ? (itemNumberOf(deleteTarget) ?? '—') : '—'}<T>) and its zero-quantity
              batches from the local catalogue. Receiving history and issued invoices keep their own
              snapshots and are not changed.</T>
            </DialogContentText>
            <DialogContentText>
              <T>Items with stock on hand cannot be deleted - mark them discontinued instead so they
              stop being reordered without breaking existing stock.</T>
            </DialogContentText>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setDeleteTarget(null)}><T>Cancel</T></Button>
          <Button color="error" variant="contained" onClick={confirmDelete}><T>Delete Item</T></Button>
        </DialogActions>
      </Dialog>
      </>
      )}
    </Box>
  );
}

// Memoized rows: keystroke renders (urgent pass, deferred filter not yet updated) reuse the
// previous table instead of re-diffing 50 MUI rows per character typed at catalogue scale.
const ItemRows = memo(function ItemRows({
  rows, manufacturerNamesByKey, vendorNamesByNo, onOpenEdit, onRequestDelete, onPrintLabels,
}: {
  rows: Array<{ item: Item; itemNo: number | undefined; totals: ReturnType<typeof itemMovementTotals> }>;
  manufacturerNamesByKey: Map<string, string>;
  vendorNamesByNo: Map<string, string>;
  onOpenEdit: (item: Item) => void;
  onRequestDelete: (item: Item) => void;
  onPrintLabels: (item: Item) => void;
}) {
  const tr = useT();
  return (
    <>
            {rows.map(({ item, itemNo, totals }) => {
              const low = totals.onHandQty <= item.reorderLevel;
              return (
                <TableRow key={item.id} hover sx={{ cursor: 'pointer' }} onClick={() => onOpenEdit(item)}>
                  <TableCell sx={{ minWidth: 240 }}>
                    <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                      <Typography variant="body2" sx={{ fontWeight: 700 }}>{item.nameEn}</Typography>
                      {item.controlledStatus && (
                        <Chip
                          size="small"
                          color="error"
                          variant="outlined"
                          label={tr(CONTROLLED_STATUS_LABEL[item.controlledStatus])}
                        />
                      )}
                      {(item.dosageIds?.length ?? 0) > 0 && (
                        <Chip
                          size="small"
                          color="primary"
                          variant="outlined"
                          label={`${item.dosageIds!.length} direction${item.dosageIds!.length === 1 ? '' : 's'}`}
                        />
                      )}
                    </Stack>
                    <Typography variant="caption" color="text.secondary">
                      {item.itemCode ?? '—'} · #{itemNo ?? '—'} · {item.nameAr || '—'}
                      {item.scientificName ? ` · ${item.scientificName}` : ''}
                      {item.manufacturerNo
                        ? `${tr(" · Mfr ")}${manufacturerNamesByKey.get(item.manufacturerNo.trim().toLowerCase()) ?? item.manufacturerNo}`
                        : ''}
                      {item.vendorNo
                        ? `${tr(" · Vendor ")}${vendorNamesByNo.get(item.vendorNo) ?? item.vendorNo}`
                        : ''}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    {(() => {
                      const codes = itemCodes(item);
                      // Every code is listed, not just a "+N more" hint: the owner asked for several
                      // barcodes/GTINs per item, so they must be able to see them at a glance.
                      return codes.map((code, idx) => (
                        <Typography
                          key={code}
                          variant={idx === 0 ? 'body2' : 'caption'}
                          color={idx === 0 ? 'text.primary' : 'text.secondary'}
                          sx={{ fontFamily: 'monospace', display: 'block', lineHeight: 1.3 }}
                        >
                          {code}
                          {idx === 0 && codes.length > 1 ? tr("(main)") : ''}
                        </Typography>
                      ));
                    })()}
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">{item.category || '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">{item.unit || '—'}</Typography>
                  </TableCell>
                  <TableCell>{item.location || '—'}</TableCell>
                  <TableCell align="center">
                    <Chip size="small" variant="outlined" label={`${Math.round(item.vatRate * 100)}%`} />
                  </TableCell>
                  <TableCell align="right">
                    {item.basePrice === 0
                      ? <Chip size="small" color="warning" variant="outlined" label={tr('No price')} />
                      : formatMoney(item.basePrice)}
                  </TableCell>
                  <TableCell align="right">
                    {item.pack ? (
                      <>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>
                          {formatPackShort(item.pack, totals.onHandQty)}
                        </Typography>
                        {low && <Chip size="small" color="warning" label={tr('Reorder')} sx={{ mt: 0.25 }} />}
                      </>
                    ) : (
                      <>
                        <Typography variant="body2" sx={{ fontWeight: 700 }}>{formatQty(totals.onHandQty)}</Typography>
                        {low && <Chip size="small" color="warning" label={tr('Reorder')} sx={{ mt: 0.25 }} />}
                      </>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="body2">
                      {item.reorderLevel} / {item.maxLevel ?? '—'}
                    </Typography>
                    {item.pack && (
                      <Typography variant="caption" color="text.secondary">
                        {formatPackShort(item.pack, item.reorderLevel)}
                        {item.maxLevel !== undefined ? ` / ${formatPackShort(item.pack, item.maxLevel)}` : ''}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <IconButton
                      size="small"
                      color="secondary"
                      title={tr('Print barcode labels')}
                      aria-label={tr('Print barcode labels')}
                      onClick={(e) => { e.stopPropagation(); onPrintLabels(item); }}
                    >
                      <QrCode2OutlinedIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      title={tr('Edit item')}
                      onClick={(e) => { e.stopPropagation(); onOpenEdit(item); }}
                    >
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                    <IconButton
                      size="small"
                      title={tr('Delete item')}
                      onClick={(e) => { e.stopPropagation(); onRequestDelete(item); }}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                  <TableCell>
                    {item.isActive === false ? (
                      <Chip size="small" color="default" label={tr('Discontinued')} />
                    ) : (
                      <Chip size="small" color="success" variant="outlined" label={tr('Active')} />
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
    </>
  );
});
