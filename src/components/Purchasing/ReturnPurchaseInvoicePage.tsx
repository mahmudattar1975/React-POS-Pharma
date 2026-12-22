import { useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Checkbox, Chip, createFilterOptions, Dialog, DialogActions, DialogContent,
  DialogTitle, Divider, FormControlLabel, IconButton, Paper,
  Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PrintIcon from '@mui/icons-material/Print';
import VisibilityIcon from '@mui/icons-material/Visibility';
import AssignmentReturnIcon from '@mui/icons-material/AssignmentReturn';
import type { Item } from '../../types/catalog';
import type { PurchaseInvoice, PurchaseLine } from '../../types/purchasing';
import { PARTY_TYPE_FLAG, type PartyTypeFlag } from '../../types/party';
import { buildPartyTable } from '../../utils/party';
import { alertWithSound } from '../../utils/alertSound';
import { formatMoney, formatQty, formatUnitPrice } from '../../utils/format';
import {
  computePurchaseTotals,
  pricePurchaseLine,
  purchaseReturnLineKey,
  returnedQuantitiesByLine,
  splitReturnQty,
} from '../../utils/purchasing';
import { itemCodes } from '../../utils/itemMaster';
import { matchesGs1Scan } from '../../utils/gs1';
import { useCatalogStore } from '../../store/catalogStore';

const itemNameFilter = createFilterOptions<Item>();
import { usePurchasingStore } from '../../store/purchasingStore';
import { useBranchPurchases } from '../../store/branchSelectors';
import { useCostCenterStore } from '../../store/costCenterStore';
import { useSettingsStore } from '../../store/settingsStore';
import { allocateDocumentRange } from '../../api/documentApi';
import PurchaseInvoiceDocument from './PurchaseInvoiceDocument';
import ExportDocumentMenu from '../common/ExportDocumentMenu';
import { purchaseReturnDocumentExport } from '../../utils/documentExport';

import { T, useT } from '../../i18n';
export default function ReturnPurchaseInvoicePage() {
  const tr = useT();
  const invoices = useBranchPurchases();
  const {
    vendors,
    receiveReturnInvoice,
    updateReturnInvoice,
    deletePurchaseInvoice,
    nextReturnNo,
    reservedPurchaseRange,
    reservePurchaseRange,
  } = usePurchasingStore();
  const { items } = useCatalogStore();
  const cashierName = useSettingsStore((s) => s.settings.cashierName);
  const centers = useCostCenterStore((s) => s.centers);
  const defaultCostCenterId = useSettingsStore((s) => s.settings.costCenterId);

  // ---- header fields
  const [partyType, setPartyType] = useState<PartyTypeFlag>(PARTY_TYPE_FLAG.vendor);
  const [partyId, setPartyId] = useState('');
  const [costCenterId, setCostCenterId] = useState<string | undefined>(defaultCostCenterId);
  const [creditNoteNo, setCreditNoteNo] = useState('');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [returnReason, setReturnReason] = useState('');
  const [originalInvoice, setOriginalInvoice] = useState<PurchaseInvoice | null>(null);

  // ---- line entry (manual returns without a linked purchase)
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [qty, setQty] = useState('');
  const [bonusQty, setBonusQty] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [unitPurchasePrice, setUnitPurchasePrice] = useState('');
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [posted, setPosted] = useState<PurchaseInvoice | null>(null);
  // Posted-return row actions: inspect, print, modify or delete a return exactly like a purchase.
  const [viewing, setViewing] = useState<PurchaseInvoice | null>(null);
  const [editing, setEditing] = useState<PurchaseInvoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseInvoice | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [printing, setPrinting] = useState<PurchaseInvoice | null>(null);

  const partyTable = useMemo(() => buildPartyTable(vendors), [vendors]);
  const partyOptions = useMemo(() => partyTable.filter((p) => p.typeFlag === partyType), [partyTable, partyType]);
  const party = vendors.find((v) => v.id === partyId && v.typeFlag === partyType);
  const selectedParty = partyOptions.find((p) => p.id === partyId) ?? null;
  // The link picker searches every posted purchase, not only the currently selected party's
  // invoices: the owner often starts from the paper document (PUR-000001) and lets the party fill
  // itself in. Once a party is chosen, the list narrows to that party.
  const partyInvoices = useMemo(
    () => invoices.filter((inv) => !inv.isReturn && (!partyId || inv.vendorId === partyId)),
    [invoices, partyId]
  );
  // Returns are their own documents; the purchase-invoice history deliberately excludes them.
  const postedReturns = useMemo(() => invoices.filter((inv) => inv.isReturn).reverse(), [invoices]);

  // Zero-quantity rows are drafts the owner has cleared, not return lines - keep them out of the
  // document and its totals.
  const returnLines = useMemo(() => lines.filter((l) => l.qty + (l.bonusQty || 0) > 0), [lines]);
  const totals = useMemo(() => computePurchaseTotals(returnLines), [returnLines]);

  // Everything already credited against the linked purchase, per item + batch. A second return
  // against the same document may only take what is still left. When editing, the return being
  // replaced is excluded: its old quantities become available again.
  const alreadyReturned = useMemo(
    () =>
      originalInvoice
        ? returnedQuantitiesByLine(
            invoices,
            originalInvoice.vendorId,
            originalInvoice.vendorInvoiceNo,
            editing?.id
          )
        : new Map<string, { qty: number; bonusQty: number }>(),
    [invoices, originalInvoice, editing]
  );
  const purchasedByLine = useMemo(() => {
    const purchased = new Map<string, { qty: number; bonusQty: number }>();
    if (!originalInvoice) return purchased;
    for (const line of originalInvoice.lines) {
      const key = purchaseReturnLineKey(line.itemId, line.batchNo);
      const current = purchased.get(key) ?? { qty: 0, bonusQty: 0 };
      current.qty += line.qty;
      current.bonusQty += line.bonusQty || 0;
      purchased.set(key, current);
    }
    return purchased;
  }, [originalInvoice]);

  function remainingFor(line: PurchaseLine) {
    const key = purchaseReturnLineKey(line.itemId, line.batchNo);
    const bought = purchasedByLine.get(key) ?? { qty: line.qty, bonusQty: line.bonusQty || 0 };
    const previous = alreadyReturned.get(key) ?? { qty: 0, bonusQty: 0 };
    return {
      qty: Math.max(0, bought.qty - previous.qty),
      bonusQty: Math.max(0, bought.bonusQty - previous.bonusQty),
    };
  }

  const overReturnedLines = originalInvoice
    ? returnLines.filter((line) => {
        const remaining = remainingFor(line);
        return line.qty > remaining.qty + 1e-9 || line.bonusQty > remaining.bonusQty + 1e-9;
      })
    : [];
  // True when every line on the linked purchase has already been credited.
  const fullyReturned = !!originalInvoice && originalInvoice.lines.every((line) => {
    const remaining = remainingFor(line);
    return remaining.qty + remaining.bonusQty <= 0;
  });

  const lineValid = !!selectedItem && (Number(qty) > 0 || Number(bonusQty) > 0) && !!batchNo.trim() && Number(unitPurchasePrice) >= 0;
  const invoiceHeaderValid = !!party && !!creditNoteNo.trim() && returnLines.length > 0 && overReturnedLines.length === 0;

  // Re-price a row when the owner edits its quantity. The linked line keeps the original vendor
  // discount tiers and unit price - a partial return is the same purchase, just fewer units.
  function repriceLine(line: PurchaseLine, nextQty: number, nextBonusQty: number): PurchaseLine {
    const paid = Math.max(0, Number.isFinite(nextQty) ? nextQty : 0);
    const bonus = Math.max(0, Number.isFinite(nextBonusQty) ? nextBonusQty : 0);
    const item = items.find((i) => i.id === line.itemId);
    if (!item) return { ...line, qty: paid, bonusQty: bonus, totalQty: paid + bonus };
    return pricePurchaseLine({
      item,
      qty: paid,
      bonusQty: bonus,
      packLevel: line.packLevel,
      batchNo: line.batchNo,
      expiryDate: line.expiryDate,
      unitPurchasePrice: line.unitPurchasePrice,
      discountTiers: [line.discount1Percent, line.discount2Percent, line.discount3Percent],
      existingId: line.id,
    });
  }

  function updateLine(lineId: string, patch: { qty?: number; bonusQty?: number }) {
    setLines((current) =>
      current.map((line) =>
        line.id === lineId
          ? repriceLine(line, patch.qty ?? line.qty, patch.bonusQty ?? line.bonusQty)
          : line
      )
    );
  }

  // The owner counts the physical units going back, not the paid/free split behind them: typing
  // that total re-splits it in the proportion still returnable (bought 100 paid + 25 bonus,
  // returning 20 sends back 16 paid + 4 bonus). Paid/Bonus stay editable by hand afterwards.
  function updateLineTotal(line: PurchaseLine, totalQty: number) {
    const remaining = remainingFor(line);
    updateLine(line.id, splitReturnQty(totalQty, remaining.qty, remaining.bonusQty));
  }

  function resetLineEntry() {
    setSelectedItem(null);
    setQty('');
    setBonusQty('');
    setBatchNo('');
    setUnitPurchasePrice('');
  }

  function addLine() {
    if (!lineValid || !selectedItem) return;
    const line = pricePurchaseLine({
      item: selectedItem,
      qty: Number(qty),
      bonusQty: Number(bonusQty) || 0,
      batchNo: batchNo.trim(),
      expiryDate: null,
      unitPurchasePrice: Number(unitPurchasePrice),
      discountTiers: [0, 0, 0],
    });
    setLines((current) => [...current, line]);
    resetLineEntry();
  }

  function handleOriginalInvoiceSelect(inv: PurchaseInvoice | null) {
    setOriginalInvoice(inv);
    // Linking starts an empty return. The owner picks the lines to send back from the original
    // invoice below - nothing is added automatically, so a 100-unit purchase can return 20.
    setLines([]);
    if (inv) {
      // Searching by PUR-000001 should be enough - fill the party in from the linked document.
      setPartyId(inv.vendorId);
      setPartyType(inv.partyType ?? PARTY_TYPE_FLAG.vendor);
      setCostCenterId(inv.costCenterId);
    }
  }

  // Add one line from the linked purchase to the return. It starts at the full remaining
  // quantity, and the return table is where the owner lowers just the paid/bonus qty.
  function addLinkedLine(originalLine: PurchaseLine) {
    const key = purchaseReturnLineKey(originalLine.itemId, originalLine.batchNo);
    if (lines.some((line) => purchaseReturnLineKey(line.itemId, line.batchNo) === key)) return;
    const remaining = remainingFor(originalLine);
    if (remaining.qty + remaining.bonusQty <= 0) return;
    setLines((current) => [...current, repriceLine(originalLine, remaining.qty, remaining.bonusQty)]);
  }

  async function post() {
    if (!invoiceHeaderValid || !party) return;
    try {
      if (!editing && !reservedPurchaseRange('return')) {
        try {
          const range = await allocateDocumentRange('purchase_return', 100, 1500);
          reservePurchaseRange('return', range.start, range.count);
        } catch {
          // Server unreachable: nextReturnNo falls back to the local counter.
        }
      }
      const returnInv: PurchaseInvoice = {
        id: editing?.id ?? 'ret-' + Date.now(),
        invoiceNo: editing?.invoiceNo ?? nextReturnNo(),
        vendorInvoiceNo: creditNoteNo.trim(),
        partyType,
        vendorId: party.id,
        vendorNo: party.vendorNo,
        vendorNameAr: party.nameAr,
        vendorNameEn: party.nameEn,
        date,
        costCenterId,
        notes: returnReason.trim() || undefined,
        isReturn: true,
        originalInvoiceNo: originalInvoice?.vendorInvoiceNo,
        returnReason: returnReason.trim(),
        // The receipt stamp belongs to the original posting; an edit must not pretend the goods
        // were sent back again.
        receivedAt: editing?.receivedAt ?? new Date().toISOString(),
        receivedBy: editing?.receivedBy ?? cashierName,
        lines: returnLines,
        ...totals,
      };
      if (editing) updateReturnInvoice(editing.id, returnInv);
      else receiveReturnInvoice(returnInv);
      setPosted(returnInv);
      setEditing(null);
      setLines([]);
      setCreditNoteNo('');
      setReturnReason('');
      setOriginalInvoice(null);
    } catch (err) {
      alertWithSound(String(err));
    }
  }

  // Load a posted return into the form. Stock is not touched until Update is pressed, so
  // cancelling leaves the original return and its stock movement untouched.
  function beginEdit(invoice: PurchaseInvoice) {
    setEditing(invoice);
    setViewing(null);
    setPosted(null);
    resetLineEntry();
    setPartyType(invoice.partyType ?? PARTY_TYPE_FLAG.vendor);
    setPartyId(invoice.vendorId);
    setCostCenterId(invoice.costCenterId);
    setCreditNoteNo(invoice.vendorInvoiceNo);
    setDate(invoice.date);
    setReturnReason(invoice.returnReason ?? invoice.notes ?? '');
    setOriginalInvoice(
      invoice.originalInvoiceNo
        ? invoices.find(
            (i) =>
              !i.isReturn &&
              i.vendorId === invoice.vendorId &&
              i.vendorInvoiceNo === invoice.originalInvoiceNo
          ) ?? null
        : null
    );
    setLines(invoice.lines);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditing(null);
    setLines([]);
    resetLineEntry();
    setCreditNoteNo('');
    setReturnReason('');
    setOriginalInvoice(null);
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    try {
      // Reverses the return's negative stock events, putting the units back on their batches.
      deletePurchaseInvoice(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteError(null);
      if (editing?.id === deleteTarget.id) cancelEdit();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  }

  const printingParty = printing ? vendors.find((v) => v.id === printing.vendorId) : undefined;
  const printingCenter = printing?.costCenterId ? centers.find((c) => c.id === printing.costCenterId) : undefined;

  return (
    <Box>
      <Stack spacing={2}>
        {posted && (
          <Alert
            severity="success"
            onClose={() => setPosted(null)}
            action={
              <Button color="inherit" size="small" startIcon={<PrintIcon />} onClick={() => setPrinting(posted)}>
                <T>Print</T>
              </Button>
            }
          >
            <T>Return</T> {posted.vendorInvoiceNo} <T>saved for</T> {posted.vendorNameEn}<T>. Stock has been adjusted.</T>
          </Alert>
        )}

        {editing && (
          <Alert
            severity="info"
            action={<Button color="inherit" size="small" onClick={cancelEdit}><T>Cancel edit</T></Button>}
          >
            <T>Editing return</T> {editing.invoiceNo} · {editing.vendorInvoiceNo} · {editing.vendorNameEn}<T>. Saving
            reverses this return's stock movement and posts the corrected lines; cancelling leaves it
            untouched.</T>
          </Alert>
        )}

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
            <AssignmentReturnIcon sx={{ color: '#e65100' }} fontSize="small" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Purchase Return Details</T></Typography>
          </Stack>
          <Stack spacing={2}>
            <FormControlLabel
              control={<Checkbox checked={partyType === PARTY_TYPE_FLAG.customer} onChange={(e) => {
                setPartyType(e.target.checked ? PARTY_TYPE_FLAG.customer : PARTY_TYPE_FLAG.vendor);
                setPartyId('');
                setOriginalInvoice(null);
                setLines([]);
              }} />}
              label={tr('Customer Return')}
            />
            <Stack direction="row" spacing={2}>
              <Autocomplete
                fullWidth
                sx={{ flex: 1, minWidth: 0 }}
                size="small"
                options={partyOptions}
                value={selectedParty}
                onChange={(_, value) => {
                  setPartyId(value?.id ?? '');
                  setOriginalInvoice(null);
                  setLines([]);
                }}
                getOptionLabel={(p) => `${p.no} — ${p.nameEn}`}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                filterOptions={(options, state) => {
                  const query = state.inputValue.trim().toLowerCase();
                  if (!query) return options;
                  return options.filter((p) =>
                    [p.no, p.nameEn, p.nameAr, p.vatNumber, p.glnNo, p.phone]
                      .some((value) => (value ?? '').toLowerCase().includes(query))
                  );
                }}
                renderOption={(props, p) => (
                  <li {...props} key={p.id}>
                    <Box>
                      <Typography variant="body2">{p.no} — {p.nameEn}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {p.nameAr}
                        {p.phone ? ` · ${p.phone}` : ''}
                        {p.vatNumber ? `${tr(" · VAT ")}${p.vatNumber}` : ''}
                        {p.glnNo ? `${tr(" · GLN ")}${p.glnNo}` : ''}
                      </Typography>
                    </Box>
                  </li>
                )}
                noOptionsText={`No ${partyType === PARTY_TYPE_FLAG.customer ? 'customers' : 'vendors'} found`}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={partyType === PARTY_TYPE_FLAG.customer ? 'Search customer' : 'Search vendor'}
                    placeholder={tr('Name, no, VAT, GLN or phone')}
                  />
                )}
              />
              <Autocomplete
                size="small"
                fullWidth
                sx={{ flex: 1, minWidth: 0 }}
                options={partyInvoices}
                getOptionLabel={(o) => `${o.invoiceNo} · ${o.vendorInvoiceNo} (${o.date})`}
                isOptionEqualToValue={(option, value) => option.id === value.id}
                filterOptions={(options, state) => {
                  const query = state.inputValue.trim().toLowerCase();
                  if (!query) return options;
                  return options.filter((o) =>
                    [o.invoiceNo, o.vendorInvoiceNo, o.vendorNo, o.vendorNameEn, o.vendorNameAr, o.date]
                      .some((value) => (value ?? '').toLowerCase().includes(query))
                  );
                }}
                value={originalInvoice}
                onChange={(_, v) => handleOriginalInvoiceSelect(v)}
                renderInput={(params) => (
                  <TextField {...params} label={tr('Link to original invoice')} placeholder={tr('PUR-000001 or party doc. no')} />
                )}
              />
            </Stack>
            <Stack direction="row" spacing={1.5}>
              <TextField label={tr('Return seq.')} value={editing?.invoiceNo ?? nextReturnNo()} size="small" fullWidth slotProps={{ input: { readOnly: true } }} helperText={editing ? 'System number — fixed on modify' : 'System number — assigned when posted'} />
              <TextField label={tr('Return No')} value={creditNoteNo} onChange={(e) => setCreditNoteNo(e.target.value)} size="small" fullWidth helperText={tr('Party credit note no')} />
              <TextField label={tr('Date')} type="date" value={date} onChange={(e) => setDate(e.target.value)} size="small" slotProps={{ inputLabel: { shrink: true } }} fullWidth />
            </Stack>
            <TextField label={tr('Reason')} value={returnReason} onChange={(e) => setReturnReason(e.target.value)} size="small" fullWidth multiline rows={2} />
          </Stack>
        </Paper>

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}><T>Returned Items</T></Typography>
          <Stack spacing={2}>
            {!originalInvoice && (
              <>
                <Autocomplete options={items} value={selectedItem} onChange={(_, v) => setSelectedItem(v)} getOptionLabel={(o) => o.nameEn} filterOptions={(options, state) => { const byName = itemNameFilter(options, state); const byGs1 = options.filter((o) => matchesGs1Scan(itemCodes(o), state.inputValue)); return byGs1.length ? [...byGs1, ...byName.filter((o) => !byGs1.includes(o))] : byName; }} renderInput={(params) => <TextField {...params} label={tr('Search item')} size="small" />} />
                <Stack direction="row" spacing={2}>
                  <TextField label={tr('Qty')} type="number" value={qty} onChange={(e) => setQty(e.target.value)} size="small" fullWidth />
                  <TextField label={tr('Bonus')} type="number" value={bonusQty} onChange={(e) => setBonusQty(e.target.value)} size="small" fullWidth />
                  <TextField label={tr('Batch')} value={batchNo} onChange={(e) => setBatchNo(e.target.value)} size="small" fullWidth />
                  <TextField label={tr('Price')} type="number" value={unitPurchasePrice} onChange={(e) => setUnitPurchasePrice(e.target.value)} size="small" fullWidth />
                </Stack>
                <Button variant="outlined" disabled={!lineValid} onClick={addLine}><T>Add line</T></Button>
              </>
            )}
            {originalInvoice && (
              <Typography variant="body2" color="text.secondary">
                <T>Linked to</T> {originalInvoice.invoiceNo} <T>· party doc.</T> {originalInvoice.vendorInvoiceNo}<T>. Pick the
                lines to send back, then edit only their paid/bonus quantity in the return list.</T>
              </Typography>
            )}
            {originalInvoice && (
              <>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}><T>Original invoice lines</T></Typography>
                <TableContainer>
                  <Table size="small" aria-label={tr('Original invoice lines')}>
                    <TableHead>
                      <TableRow>
                        <TableCell><T>Item</T></TableCell>
                        <TableCell><T>Batch</T></TableCell>
                        <TableCell align="right"><T>Purchased</T></TableCell>
                        <TableCell align="right"><T>Already returned</T></TableCell>
                        <TableCell align="right"><T>Still returnable</T></TableCell>
                        <TableCell />
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {originalInvoice.lines.map((line) => {
                        const key = purchaseReturnLineKey(line.itemId, line.batchNo);
                        const previous = alreadyReturned.get(key) ?? { qty: 0, bonusQty: 0 };
                        const remaining = remainingFor(line);
                        const added = lines.some((l) => purchaseReturnLineKey(l.itemId, l.batchNo) === key);
                        const exhausted = remaining.qty + remaining.bonusQty <= 0;
                        return (
                          <TableRow key={line.id}>
                            <TableCell>{line.itemNameEn}</TableCell>
                            <TableCell>{line.batchNo}</TableCell>
                            <TableCell align="right">{formatQty(line.qty)} + {formatQty(line.bonusQty || 0)} <T>bonus</T></TableCell>
                            <TableCell align="right">{formatQty(previous.qty)} + {formatQty(previous.bonusQty)} <T>bonus</T></TableCell>
                            <TableCell align="right">{formatQty(remaining.qty)} + {formatQty(remaining.bonusQty)} <T>bonus</T></TableCell>
                            <TableCell align="right">
                              <Button
                                size="small"
                                variant="outlined"
                                disabled={added || exhausted}
                                onClick={() => addLinkedLine(line)}
                              >
                                {added ? tr("Added") : exhausted ? tr("Fully returned") : tr("Add to return")}
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
                {fullyReturned && <Alert severity="info"><T>This invoice has already been fully returned.</T></Alert>}
                {!fullyReturned && lines.length === 0 && (
                  <Typography variant="body2" color="text.secondary">
                    <T>No return lines selected yet — use “Add to return” above.</T>
                  </Typography>
                )}
              </>
            )}
            {lines.length > 0 && (
              <>
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}><T>Selected return lines</T></Typography>
                <TableContainer>
                  <Table size="small" aria-label={tr('Return lines')}>
                    <TableHead>
                      <TableRow>
                        <TableCell><T>Item</T></TableCell>
                        <TableCell align="right"><T>Paid qty</T></TableCell>
                        <TableCell align="right"><T>Bonus qty</T></TableCell>
                        <TableCell align="right"><T>Total return qty</T></TableCell>
                        <TableCell><T>Batch</T></TableCell>
                        {originalInvoice && <TableCell align="right"><T>Still returnable</T></TableCell>}
                        <TableCell align="right"><T>Total</T></TableCell>
                        <TableCell />
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {lines.map((l) => {
                        const remaining = remainingFor(l);
                        return (
                          <TableRow key={l.id}>
                            <TableCell>{l.itemNameEn}</TableCell>
                            <TableCell align="right">
                              <TextField
                                type="number"
                                size="small"
                                value={l.qty || ''}
                                onChange={(e) => updateLine(l.id, { qty: Number(e.target.value) })}
                                sx={{ width: 90 }}
                                slotProps={{ htmlInput: { min: 0, 'aria-label': `Return paid qty ${l.itemNameEn}` } }}
                              />
                            </TableCell>
                            <TableCell align="right">
                              <TextField
                                type="number"
                                size="small"
                                value={l.bonusQty || ''}
                                onChange={(e) => updateLine(l.id, { bonusQty: Number(e.target.value) })}
                                sx={{ width: 90 }}
                                slotProps={{ htmlInput: { min: 0, 'aria-label': `Return bonus qty ${l.itemNameEn}` } }}
                              />
                            </TableCell>
                            <TableCell align="right">
                              <TextField
                                type="number"
                                size="small"
                                value={(l.qty + (l.bonusQty || 0)) || ''}
                                onChange={(e) => updateLineTotal(l, Number(e.target.value))}
                                sx={{ width: 90 }}
                                slotProps={{ htmlInput: { min: 0, 'aria-label': `Total return qty ${l.itemNameEn}` } }}
                              />
                            </TableCell>
                            <TableCell>{l.batchNo}</TableCell>
                            {originalInvoice && (
                              <TableCell align="right">{formatQty(remaining.qty)} + {formatQty(remaining.bonusQty)} <T>bonus</T></TableCell>
                            )}
                            <TableCell align="right">{formatMoney(l.totalInclVat)}</TableCell>
                            <TableCell>
                              <IconButton size="small" color="error" aria-label={tr('Remove returned line')} onClick={() => setLines(ls => ls.filter(x => x.id !== l.id))}>
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>
                <Typography variant="caption" color="text.secondary">
                  <T>Type the total quantity being returned and the Paid/Bonus quantities split in the
                  original purchase proportion (e.g. bought 100 paid + 25 bonus, returning 20 sends back
                  16 paid + 4 bonus). Paid and Bonus can still be adjusted by hand.</T>
                </Typography>
              </>
            )}
            {overReturnedLines.length > 0 && (
              <Alert severity="warning">
                <T>A return cannot exceed what was purchased and not already returned:</T>{' '}
                {overReturnedLines
                  .map((l) => {
                    const remaining = remainingFor(l);
                    return `${l.itemNameEn}${tr(" (max ")}${formatQty(remaining.qty)}${tr("paid + ")}${formatQty(remaining.bonusQty)}${tr("bonus)")}`;
                  })
                  .join('; ')}
                .
              </Alert>
            )}
            {returnLines.length > 0 && <Box sx={{ alignSelf: 'flex-end', minWidth: 200 }}><Typography variant="subtitle1"><strong><T>Total Return: SAR</T> {formatMoney(totals.totalInclVat)}</strong></Typography></Box>}
          </Stack>
        </Paper>

        <Button variant="contained" size="large" color="warning" startIcon={<AssignmentReturnIcon />} onClick={post} disabled={!invoiceHeaderValid}>
          {editing ? tr("Update Return") : tr("Post Return")}
        </Button>

        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 2 }}>
            <AssignmentReturnIcon sx={{ color: '#c62828' }} fontSize="small" />
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Posted Returns</T></Typography>
          </Stack>
          {postedReturns.length === 0 ? (
            <Typography variant="body2" color="text.secondary"><T>No purchase returns posted yet.</T></Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Return seq.</T></TableCell>
                    <TableCell><T>Party doc. no</T></TableCell>
                    <TableCell><T>Party No.</T></TableCell>
                    <TableCell><T>Date</T></TableCell>
                    <TableCell><T>Original doc.</T></TableCell>
                    <TableCell align="right"><T>Lines</T></TableCell>
                    <TableCell align="right"><T>Total (SAR)</T></TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {postedReturns.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell>{r.invoiceNo}</TableCell>
                      <TableCell>{r.vendorInvoiceNo}</TableCell>
                      <TableCell>{r.vendorNo ?? '—'}</TableCell>
                      <TableCell>{r.date}</TableCell>
                      <TableCell>{r.originalInvoiceNo ?? '—'}</TableCell>
                      <TableCell align="right">{r.lines.length}</TableCell>
                      <TableCell align="right">{formatMoney(r.totalInclVat)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <IconButton size="small" color="info" onClick={() => setViewing(r)} aria-label={tr('View return')}>
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                        <IconButton size="small" color="primary" onClick={() => setPrinting(r)} aria-label={tr('Print return')}>
                          <PrintIcon fontSize="small" />
                        </IconButton>
                        <ExportDocumentMenu exportDoc={purchaseReturnDocumentExport(r)} onPdf={() => setPrinting(r)} />
                        <IconButton size="small" color="warning" onClick={() => beginEdit(r)} aria-label={tr('Modify return')}>
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => { setDeleteError(null); setDeleteTarget(r); }}
                          aria-label={tr('Delete return')}
                        >
                          <DeleteOutlineIcon fontSize="small" />
                        </IconButton>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Paper>
      </Stack>

      <Dialog open={!!viewing} onClose={() => setViewing(null)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
            <AssignmentReturnIcon color="warning" fontSize="small" />
            <span>{viewing?.invoiceNo}</span>
          </Stack>
          <IconButton size="small" onClick={() => setViewing(null)} aria-label={tr('Close')}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent>
          {viewing && (
            <Stack spacing={1}>
              <Typography variant="body2" component="div" sx={{ fontWeight: 700 }}>
                <Chip
                  size="small"
                  variant="outlined"
                  label={viewing.partyType === PARTY_TYPE_FLAG.customer ? 'Customer return' : 'Purchase return'}
                  sx={{ mr: 1 }}
                />
                {viewing.vendorNo ?? vendors.find((v) => v.id === viewing.vendorId)?.vendorNo ?? '—'}
                {' · '}
                {viewing.vendorNameAr}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                <T>Party credit note no:</T> <strong>{viewing.vendorInvoiceNo}</strong>
                {viewing.originalInvoiceNo ? `${tr(" · against ")}${viewing.originalInvoiceNo}` : tr(" · manual return")}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {viewing.vendorNameEn} · {viewing.date} <T>· sent back by</T> {viewing.receivedBy}
                {viewing.returnReason ? ` · ${viewing.returnReason}` : ''}
              </Typography>
              <Divider />
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Item</T></TableCell>
                    <TableCell align="right"><T>Paid qty</T></TableCell>
                    <TableCell align="right"><T>Bonus qty</T></TableCell>
                    <TableCell><T>Batch / expiry</T></TableCell>
                    <TableCell align="right"><T>Unit price</T></TableCell>
                    <TableCell align="right"><T>Total</T></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {viewing.lines.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>{l.itemNameEn}</TableCell>
                      <TableCell align="right">{formatQty(l.qty)}</TableCell>
                      <TableCell align="right">{formatQty(l.bonusQty || 0)}</TableCell>
                      <TableCell>{l.batchNo} · {l.expiryDate ?? '—'}</TableCell>
                      <TableCell align="right">{formatUnitPrice(l.unitPurchasePrice)}</TableCell>
                      <TableCell align="right">{formatMoney(l.totalInclVat)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Divider />
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography variant="body2"><T>Subtotal (excl. VAT)</T></Typography>
                <Typography variant="body2">{formatMoney(viewing.subtotalExclVat)}</Typography>
              </Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography variant="body2"><T>VAT</T></Typography>
                <Typography variant="body2">{formatMoney(viewing.totalVatAmount)}</Typography>
              </Stack>
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography variant="body2" sx={{ fontWeight: 700 }}><T>Total credited (SAR)</T></Typography>
                <Typography variant="body2" sx={{ fontWeight: 700 }}>{formatMoney(viewing.totalInclVat)}</Typography>
              </Stack>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          {viewing && (
            <ExportDocumentMenu
              exportDoc={purchaseReturnDocumentExport(viewing)}
              onPdf={() => { setPrinting(viewing); setViewing(null); }}
              renderButton={(open) => (
                <Button variant="outlined" color="success" onClick={(e) => open(e.currentTarget)}>
                  <T>Save / export</T>
                </Button>
              )}
            />
          )}
          <Button
            variant="outlined"
            color="primary"
            startIcon={<PrintIcon />}
            onClick={() => {
              setPrinting(viewing);
              setViewing(null);
            }}
          >
            <T>Print A4</T>
          </Button>
          <Button
            color="warning"
            startIcon={<EditOutlinedIcon />}
            onClick={() => { if (viewing) beginEdit(viewing); }}
          >
            <T>Modify</T>
          </Button>
          <Button onClick={() => setViewing(null)}><T>Close</T></Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!deleteTarget} onClose={() => setDeleteTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle><T>Delete</T> {deleteTarget?.invoiceNo}?</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 0.5 }}>
            {deleteError && <Alert severity="error" onClose={() => setDeleteError(null)}>{deleteError}</Alert>}
            <Typography variant="body2">
              <T>This removes the return from history and puts its returned units back into the batches
              it came from.</T>
            </Typography>
            <Typography variant="body2" color="text.secondary">
              <T>If part of the returned goods has already been sold or moved, deletion is refused.</T>
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setDeleteTarget(null)}><T>Cancel</T></Button>
          <Button color="error" variant="contained" onClick={confirmDelete}><T>Delete Return</T></Button>
        </DialogActions>
      </Dialog>

      <PurchaseInvoiceDocument open={printing !== null} invoice={printing} party={printingParty} costCenterLabel={printingCenter ? (printingCenter.code + ' · ' + printingCenter.nameEn) : undefined} onClose={() => setPrinting(null)} />
    </Box>
  );
}
