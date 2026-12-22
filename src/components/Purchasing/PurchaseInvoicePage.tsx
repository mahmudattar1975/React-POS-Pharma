import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  Alert, Autocomplete, Box, Button, Checkbox, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  Divider, FormControl, FormControlLabel, IconButton, InputAdornment, InputLabel, List, ListItemButton,
  ListItemText, MenuItem, Paper, Popover, Select, Stack, Table, TableBody, TableCell, TableContainer, TableHead,
  TableRow, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CalculateOutlinedIcon from '@mui/icons-material/CalculateOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import PrintIcon from '@mui/icons-material/Print';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ReceiptLongIcon from '@mui/icons-material/ReceiptLong';
import ReplayOutlinedIcon from '@mui/icons-material/ReplayOutlined';
import type { Item, PackLevel } from '../../types/catalog';
import type { PurchaseInvoice, PurchaseLine } from '../../types/purchasing';
import { PARTY_TYPE_FLAG, type PartyTypeFlag } from '../../types/party';
import { buildPartyTable } from '../../utils/party';
import { computePurchaseTotals, dilutedUnitCost, discountInputToFraction, formatDiscountInput, formatDiscountPercent, formatTierAmountInput, lastBatchPurchasePrice, lastPurchaseUnitPrice, maskPercentText, previewPurchaseLine, pricePurchaseLine, tier1AmountToFraction } from '../../utils/purchasing';
import { itemCodes, itemTracksExpiry } from '../../utils/itemMaster';
import { gs1LookupCodes, looksLikeGs1, parseGs1 } from '../../utils/gs1';
import { PACK_LEVEL_LABEL_PLURAL, purchasePackLevels } from '../../utils/packUnits';
import { cleanVatNumberInput, isVatNumberComplete, isVatNumberEmptyOrComplete, vatBreakdownFromExcl, vatBreakdownFromIncl } from '../../utils/vat';
import { ISO_DATE_BOUNDS, isValidIsoDate } from '../../utils/date';
import { alertWithSound } from '../../utils/alertSound';
import { formatMoney, formatQty, formatUnitPrice } from '../../utils/format';
import { useCatalogStore } from '../../store/catalogStore';
import { usePurchasingStore } from '../../store/purchasingStore';
import { useContractStore, findContractPrice, contractPriceForLevel, isContractExpiringSoon } from '../../store/contractStore';
import { hasDraftContent, usePurchaseInvoiceDraftStore, type PurchaseInvoiceDraft } from '../../store/purchaseInvoiceDraftStore';
import { useBranchPurchases } from '../../store/branchSelectors';
import { useCostCenterStore } from '../../store/costCenterStore';
import { useSettingsStore } from '../../store/settingsStore';
import { allocateDocumentRange } from '../../api/documentApi';
import PurchaseInvoiceDocument from './PurchaseInvoiceDocument';
import PurchaseBarcodeLabelsDialog from './PurchaseBarcodeLabelsDialog';
import ExportPurchaseInvoiceMenu from './ExportPurchaseInvoiceMenu';
import DiscountInput from '../common/DiscountInput';

import { T, useT } from '../../i18n';
// Posted invoices are final documents, but the owner can correct or remove one: the form below
// switches into edit mode, reversing the original stock receipt first. That reversal is refused
// when part of the delivery has already been sold - use a purchase return / credit note then.
export default function PurchaseInvoicePage() {
  const tr = useT();
  const invoices = useBranchPurchases();
  const {
    vendors,
    addVendor,
    addCustomer,
    nextVendorNo,
    nextCustomerNo,
    nextPurchaseNo,
    reservedPurchaseRange,
    reservePurchaseRange,
    isVendorInvoiceNoUsed,
    receivePurchaseInvoice,
    updatePurchaseInvoice,
    deletePurchaseInvoice,
    repostPurchaseInvoiceStock,
  } = usePurchasingStore();
  const { items } = useCatalogStore();
  const cashierName = useSettingsStore((s) => s.settings.cashierName);
  // Branch (cost-center) tagging: defaults to this register's branch from settings; overridable
  // per invoice because one cash purchase (e.g. central-warehouse supplies) can belong to
  // another branch. Only ACTIVE, posting-enabled centers appear in the picker, and an invoice
  // may be posted without one - undefined rows land in the Expenses page's unassigned exception
  // list rather than blocking receiving (stock must never be blocked by accounting metadata).
  // Select the RAW center array (stable reference between store updates) - filtering inside the
  // selector itself would create a brand-new array on every read, and zustand v5's
  // useSyncExternalStore treats each "changed" snapshot as reason to re-render, looping forever
  // (page never opens). Derive filtered rows in useMemo instead, like ReportsPage does.
  const centers = useCostCenterStore((s) => s.centers);
  const defaultCostCenterId = useSettingsStore((s) => s.settings.costCenterId);
  const postingCenters = useMemo(() => centers.filter((c) => c.isActive && c.IsPostingAllowed), [centers]);
  const saveDraft = usePurchaseInvoiceDraftStore((s) => s.saveDraft);
  const clearDraft = usePurchaseInvoiceDraftStore((s) => s.clearDraft);
  // The unposted draft from the last visit to this page, read once. Leaving for another page
  // (Item Master, Vendors, the POS...) unmounts this component, so without it every field below
  // restarted blank on return; the persist effect further down keeps it current as fields change.
  const [initialDraft] = useState(() => usePurchaseInvoiceDraftStore.getState().draft);

  // ---- header fields
  // The party can be either side of the legacy FCODCSVN master: a supplier (type_flag 1, the normal
  // purchase) or a real customer account (type_flag 2, e.g. a buy-back / customer return). The
  // POS walk-in placeholder is deliberately never offered - it is a till default, not an account.
  const [partyType, setPartyType] = useState<PartyTypeFlag>(initialDraft?.partyType ?? PARTY_TYPE_FLAG.vendor);
  const [partyId, setPartyId] = useState(initialDraft?.partyId ?? '');
  const [costCenterId, setCostCenterId] = useState<string | undefined>(
    initialDraft ? initialDraft.costCenterId : defaultCostCenterId,
  );
  const [newPartyOpen, setNewPartyOpen] = useState(initialDraft?.newPartyOpen ?? false);
  const [newPartyNameEn, setNewPartyNameEn] = useState(initialDraft?.newPartyNameEn ?? '');
  const [newPartyNameAr, setNewPartyNameAr] = useState(initialDraft?.newPartyNameAr ?? '');
  const [newPartyPhone, setNewPartyPhone] = useState(initialDraft?.newPartyPhone ?? '');
  const [newPartyVat, setNewPartyVat] = useState(initialDraft?.newPartyVat ?? '');
  const [newPartyGln, setNewPartyGln] = useState(initialDraft?.newPartyGln ?? '');
  const [vendorInvoiceNo, setVendorInvoiceNo] = useState(initialDraft?.vendorInvoiceNo ?? '');
  const [date, setDate] = useState(initialDraft?.date ?? new Date().toISOString().slice(0, 10));
  const [notes, setNotes] = useState(initialDraft?.notes ?? '');

  // ---- line entry
  const [selectedItem, setSelectedItem] = useState<Item | null>(
    () => (initialDraft?.selectedItemId ? (items.find((i) => i.id === initialDraft.selectedItemId) ?? null) : null),
  );
  // POS-style item search: one field takes a scanned barcode OR a typed name/SKU and shows a short
  // suggestion list underneath, so purchase entry finds items exactly the way the till does.
  const [itemQuery, setItemQuery] = useState(initialDraft?.itemQuery ?? '');
  const [isItemSearchFocused, setIsItemSearchFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const itemSearchRef = useRef<HTMLInputElement>(null);
  const qtyRef = useRef<HTMLInputElement>(null);
  const vendorInvoiceNoRef = useRef<HTMLInputElement>(null);
  const [qty, setQty] = useState(initialDraft?.qty ?? '');
  const [bonusQty, setBonusQty] = useState(initialDraft?.bonusQty ?? '');
  const [batchNo, setBatchNo] = useState(initialDraft?.batchNo ?? '');
  const [expiryDate, setExpiryDate] = useState(initialDraft?.expiryDate ?? '');
  const [unitPurchasePrice, setUnitPurchasePrice] = useState(initialDraft?.unitPurchasePrice ?? '');
  const [contractNotice, setContractNotice] = useState<string | null>(null);
  // Selling price for this line (at the received pack level). Auto-mirrors the purchase price
  // until the cashier types a different value; for a repeat item it starts from the last
  // purchase record's sale price (see selectItem).
  const [salePrice, setSalePrice] = useState(initialDraft?.salePrice ?? '');
  const [salePriceAuto, setSalePriceAuto] = useState(initialDraft?.salePriceAuto ?? true);
  // VAT popover beside Sale Price: the operator may type the price before VAT or after it,
  // and the box derives the other two figures at the SELECTED ITEM's own VAT rate. Apply
  // writes the ex-VAT price back (the field, and the whole app, store prices before VAT);
  // closing without Apply discards the popover edits.
  const [vatAnchorEl, setVatAnchorEl] = useState<HTMLElement | null>(null);
  const [vatExcl, setVatExcl] = useState('');
  const [vatIncl, setVatIncl] = useState('');
  // Packed items: which unit this delivery line is written in. Price/qty/bonus are all in it.
  const [receiveUnit, setReceiveUnit] = useState<PackLevel>(initialDraft?.receiveUnit ?? 'box');
  // Up to three cascading vendor discount tiers, entered as fractions like the legacy screen's
  // em_11-1..3 fields (0.1667 = 16.67%). All three inputs stay visible on screen (the vendor may
  // quote 1, 2 or 3 successive discounts on the same invoice); leaving one empty simply means
  // that tier is 0, so the cascade stops there.
  const [discountPercent1, setDiscountPercent1] = useState(initialDraft?.discountPercent1 ?? '');
  // Tier-1 value off in SAR, editable both ways. It becomes the source of truth only when the
  // AMOUNT was typed (see tier1FromAmount below); typing the percent re-seeds it, so editing
  // either field re-derives the other - with the amount following qty/price changes too.
  const [discountAmount1, setDiscountAmount1] = useState(initialDraft?.discountAmount1 ?? '');
  const [discountPercent2, setDiscountPercent2] = useState(initialDraft?.discountPercent2 ?? '');
  const [discountPercent3, setDiscountPercent3] = useState(initialDraft?.discountPercent3 ?? '');
  const [lines, setLines] = useState<PurchaseLine[]>(initialDraft?.lines ?? []);
  // When set, the line-entry panel is editing this line instead of adding a new one.
  const [editingLineId, setEditingLineId] = useState<string | null>(initialDraft?.editingLineId ?? null);
  const [posted, setPosted] = useState<PurchaseInvoice | null>(null);
  // The posted invoice currently loaded into the form for correction. Null = create mode.
  const [editing, setEditing] = useState<PurchaseInvoice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseInvoice | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [repostTarget, setRepostTarget] = useState<PurchaseInvoice | null>(null);
  const [repostError, setRepostError] = useState<string | null>(null);

  const [viewing, setViewing] = useState<PurchaseInvoice | null>(null);
  // Shelf barcode labels for the invoice whose button was pressed (list row or preview).
  const [labeling, setLabeling] = useState<PurchaseInvoice | null>(null);
  // A4 goods-received document, printable from the row and from the quick-view dialog. Same
  // "reprint what was posted" rule as sales: the document is rebuilt from the stored invoice, never
  // from the current vendor/item master, so a later rename cannot rewrite history.
  const [printing, setPrinting] = useState<PurchaseInvoice | null>(null);
  // Posted-invoice search: the internal PUR-xxxxxx sequence, the party's own document number,
  // the party number, name, VAT, GLN or phone number. The owner can type "PUR-000001" and jump
  // straight to the edit action on that row.
  const [historyFilter, setHistoryFilter] = useState('');

  // Keep the unposted draft current so leaving this page (and coming back) restores the form
  // exactly as left. While a POSTED invoice is loaded for correction this is skipped: the form
  // then holds that document's values, not the draft's, and resurrecting edit mode after a
  // navigation would be wrong - the saved draft is the create-mode form from before the edit,
  // and the posted invoice itself is untouched until an edit is saved (stock reversal happens
  // only at save time), so losing the in-progress edit on navigation cannot move stock.
  useEffect(() => {
    if (editing) return;
    const draft: PurchaseInvoiceDraft = {
      partyType,
      partyId,
      costCenterId,
      vendorInvoiceNo,
      date,
      notes,
      lines,
      selectedItemId: selectedItem?.id ?? null,
      itemQuery,
      qty,
      bonusQty,
      batchNo,
      expiryDate,
      unitPurchasePrice,
      salePrice,
      salePriceAuto,
      receiveUnit,
      discountPercent1,
      discountAmount1,
      discountPercent2,
      discountPercent3,
      editingLineId,
      newPartyOpen,
      newPartyNameEn,
      newPartyNameAr,
      newPartyPhone,
      newPartyVat,
      newPartyGln,
    };
    if (hasDraftContent(draft)) saveDraft(draft);
    else clearDraft();
  }, [
    editing, partyType, partyId, costCenterId, vendorInvoiceNo, date, notes, lines,
    selectedItem, itemQuery, qty, bonusQty, batchNo, expiryDate, unitPurchasePrice,
    salePrice, salePriceAuto, receiveUnit, discountPercent1, discountAmount1, discountPercent2,
    discountPercent3, editingLineId, newPartyOpen, newPartyNameEn, newPartyNameAr,
    newPartyPhone, newPartyVat, newPartyGln, saveDraft, clearDraft,
  ]);
  const printingParty = printing
    ? vendors.find(
        (v) =>
          v.id === printing.vendorId &&
          v.typeFlag === (printing.partyType ?? PARTY_TYPE_FLAG.vendor)
      )
    : undefined;
  const printingCenter = printing?.costCenterId
    ? centers.find((c) => c.id === printing.costCenterId)
    : undefined;

  // One party table (legacy FCODCSVN): vendors and business customers are rows in the same array,
  // tagged with type_flag. The checkbox only filters this table by flag - it never switches to a
  // second, parallel list, which is what the legacy window's wcust_type switch did. POS patients
  // are a different master and never appear here.
  const partyTable = useMemo(() => buildPartyTable(vendors), [vendors]);
  const partyOptions = useMemo(
    () => partyTable.filter((p) => p.typeFlag === partyType),
    [partyTable, partyType]
  );
  const party = vendors.find((v) => v.id === partyId && v.typeFlag === partyType);
  const selectedParty = partyOptions.find((p) => p.id === partyId) ?? null;

  // Returns are posted documents too, but they are not purchases: editing or deleting one through
  // this form would move stock in the wrong direction. They live on the Purchase Returns tab.
  const purchaseInvoices = useMemo(() => invoices.filter((inv) => !inv.isReturn), [invoices]);
  const filteredInvoices = useMemo(() => {
    const query = historyFilter.trim().toLowerCase();
    if (!query) return purchaseInvoices;
    return purchaseInvoices.filter((inv) => {
      const partyRow = vendors.find((v) => v.id === inv.vendorId);
      return [
        inv.invoiceNo, // PUR-000001
        inv.vendorInvoiceNo, // the party's own paper document number
        inv.vendorNo,
        inv.vendorNameEn,
        inv.vendorNameAr,
        partyRow?.vendorNo,
        partyRow?.nameEn,
        partyRow?.nameAr,
        partyRow?.vatNumber,
        partyRow?.glnNo,
        partyRow?.phone,
      ].some((value) => (value ?? '').toLowerCase().includes(query));
    });
  }, [purchaseInvoices, vendors, historyFilter]);
  // The history table stays usable as the ledger grows: show only the newest 15 matches (the
  // source array is oldest-first), while search still runs across every posted invoice.
  const visibleInvoices = useMemo(() => [...filteredInvoices].reverse().slice(0, 15), [filteredInvoices]);

  // Tier 1 keeps its full-precision fraction when the amount was the typed value: the ##.## mask
  // would round 0.13636 to 0.1364 and post 6.82 instead of the typed 6.818. The amount field is
  // the source there; otherwise (percent typed, or no gross yet) the fraction rides the field
  // text exactly as tiers 2/3 always have.
  const entryGross = (Number(qty) || 0) * (Number(unitPurchasePrice) || 0);
  const discount1AmountNum = Number(discountAmount1);
  const tier1FromAmount =
    discountAmount1.trim() !== '' && Number.isFinite(discount1AmountNum) && entryGross > 0;
  const entryTiers = [
    tier1FromAmount ? tier1AmountToFraction(discount1AmountNum, entryGross) : discountInputToFraction(discountPercent1),
    discountInputToFraction(discountPercent2),
    discountInputToFraction(discountPercent3),
  ];
  // The per-RECEIVED-unit cost (paid + bonus) after the tier cascade - exactly what gets written to
  // Batch.costPrice when the line posts. qty 100 + bonus 10 @ 20 -> 18.182, so the preview moves
  // the moment the user types a bonus qty, which is the whole point of showing it here.
  const entryUnitCost = dilutedUnitCost({
    qty: Number(qty) || 0,
    bonusQty: Number(bonusQty) || 0,
    unitPurchasePrice: Number(unitPurchasePrice) || 0,
    discountTiers: entryTiers,
  });

  const tierValid = entryTiers.every((d) => d >= 0 && d <= 1);

  // Money read-out for the line being typed: each tier's value under its field, the VAT the item's
  // own rate adds, and the line total. Computed from the same cascade the posted line uses, and
  // shown only once there is something to compute (an item, a quantity and a price).
  const linePreview =
    selectedItem && Number(qty) > 0 && Number(unitPurchasePrice) > 0
      ? previewPurchaseLine({
          qty: Number(qty),
          unitPurchasePrice: Number(unitPurchasePrice),
          vatRate: selectedItem.vatRate,
          discountTiers: entryTiers,
        })
      : null;
  // Same substring match as the POS (name AR/EN or ANY scannable code). Capped short because the
  // list hangs under one field; Enter takes the highlighted row, or the first one.
  // Multi-term AND + GS1: every space-separated term must match, or the whole
  // input is a GS1 DataMatrix scan resolved by GTIN (see utils/gs1).
  const itemSuggestions = useMemo(() => {
    const termsLower = itemQuery.trim().split(/\s+/).filter((t) => t.length > 0).map((t) => t.toLowerCase());
    if (!termsLower.length) return [];
    const gs1Codes = gs1LookupCodes(itemQuery);
    return items
      .filter(
        (i) =>
          (gs1Codes !== null && itemCodes(i).some((code) => gs1Codes.includes(code))) ||
          termsLower.every((term) =>
            i.nameEn.toLowerCase().includes(term) ||
            i.nameAr.includes(term) ||
            itemCodes(i).some((code) => code.toLowerCase().includes(term))),
      )
      .slice(0, 8);
  }, [items, itemQuery]);
  const itemDropdownOpen = isItemSearchFocused && itemSuggestions.length > 0;
  // An item without an expiry date (Item Master switch off) must be receivable without inventing a
  // date; everything else still has to carry one. The price is always mandatory: a zero/blank
  // purchase price would post a batch with no cost and skew every margin report.
  const expiryRequired = !!selectedItem && itemTracksExpiry(selectedItem);
  const invoiceDateInvalid = !!date && !isValidIsoDate(date);
  const expiryDateInvalid = expiryRequired && !!expiryDate && !isValidIsoDate(expiryDate);
  const lineValid =
    !!selectedItem && Number(qty) > 0 && Number(bonusQty || '0') >= 0 && !!batchNo.trim() &&
    (!expiryRequired || isValidIsoDate(expiryDate)) && Number(unitPurchasePrice) > 0 && tierValid
    && (salePrice.trim() === '' || (Number.isFinite(Number(salePrice)) && Number(salePrice) >= 0));

  const totals = useMemo(() => computePurchaseTotals(lines), [lines]);

  // VAT popover beside Sale Price (see the state note by salePrice). The rate is the selected
  // item's own: 0% for SFDA-registered medicines, 15% standard-rated - so the box always
  // agrees with what the posted line will actually charge. Typing either price re-derives
  // the other two figures; Apply writes the ex-VAT price back into the Sale Price field.
  const saleVatRate = selectedItem?.vatRate ?? 0;
  const vatExclNum = Number(vatExcl);
  const vatExclValid = vatExcl.trim() !== '' && Number.isFinite(vatExclNum) && vatExclNum >= 0;
  // The VAT amount reads at 2-decimal SAR like every customer-facing figure (1.53); the two
  // editable prices keep the field's 3-decimal entry precision.
  const vatAmountDisplay = vatExclValid ? formatMoney(vatBreakdownFromExcl(vatExclNum, saleVatRate).vatAmount) : '';
  function openVatPopover(anchor: HTMLElement) {
    setVatExcl(salePrice);
    const current = Number(salePrice);
    setVatIncl(
      salePrice.trim() !== '' && Number.isFinite(current) && current >= 0
        ? String(vatBreakdownFromExcl(current, saleVatRate).inclVat)
        : '',
    );
    setVatAnchorEl(anchor);
  }
  function onVatExclChange(value: string) {
    setVatExcl(value);
    const n = Number(value);
    setVatIncl(
      value.trim() !== '' && Number.isFinite(n) && n >= 0
        ? String(vatBreakdownFromExcl(n, saleVatRate).inclVat)
        : '',
    );
  }
  function onVatInclChange(value: string) {
    setVatIncl(value);
    const n = Number(value);
    setVatExcl(
      value.trim() !== '' && Number.isFinite(n) && n >= 0
        ? String(vatBreakdownFromIncl(n, saleVatRate).exclVat)
        : '',
    );
  }
  function applyVatPopover() {
    if (!vatExclValid) return;
    setSalePrice(String(vatExclNum));
    setSalePriceAuto(false);
    setVatAnchorEl(null);
  }

  // Same double-post guard philosophy as HeadOfficeReceiving's transfer-number check: the vendor +
  // their own invoice number is the key that identifies a physical delivery, so re-entering it
  // would double-credit stock.
  const duplicateVendorInvoice =
    !!party && !!vendorInvoiceNo.trim() &&
    isVendorInvoiceNoUsed(party.id, vendorInvoiceNo, editing?.id);

  const invoiceHeaderValid = !!party && !!vendorInvoiceNo.trim() && isValidIsoDate(date) && lines.length > 0 && !duplicateVendorInvoice;

  // Goods come after the document is identified: the owner picks the vendor and types the number
  // printed on that vendor's paper invoice BEFORE any line is entered, so a line can never belong
  // to a nameless receipt or be posted against the wrong supplier (and the duplicate-invoice check
  // has a key to work with from the first line).
  const headerReadyForLines = !!party && !!vendorInvoiceNo.trim();

  function resetLineEntry() {
    setEditingLineId(null);
    setSelectedItem(null);
    setItemQuery('');
    setHighlightedIndex(-1);
    setQty('');
    setBonusQty('');
    setBatchNo('');
    setExpiryDate('');
    setUnitPurchasePrice('');
    setContractNotice(null);
    setSalePrice('');
    setSalePriceAuto(true);
    setReceiveUnit('box');
    setDiscountPercent1('');
    setDiscountAmount1('');
    setDiscountPercent2('');
    setDiscountPercent3('');
  }

  // Pick an item from the search dropdown / scan result. The unit price defaults to the item's last
  // purchase price in the invoice unit being used, so a repeat delivery is one Enter + qty away;
  // the owner can still overwrite the field, and a never-purchased item leaves it blank (the Add
  // button stays disabled until a price is typed).
  function selectItem(item: Item) {
    setSelectedItem(item);
    setItemQuery('');
    setHighlightedIndex(-1);
    // Default from the newest posted purchase in this app; for an item whose history only
    // exists as stock (opening/ERP batches, never bought here) fall back to the newest
    // batch's purchase price so the field is not left blank to retype.
    const lastPrice = lastPurchaseUnitPrice(
      item,
      invoices,
      item.pack ? receiveUnit : undefined,
      editing?.id,
    ) ?? lastBatchPurchasePrice(
      item,
      useCatalogStore.getState().batches,
      item.pack ? receiveUnit : undefined,
    );
    // Supplier contract takes precedence as the default (agreed price). User can still override.
    const contractHit = (partyType === 1 && partyId)
      ? findContractPrice({ contracts: useContractStore.getState().contracts, supplierId: partyId, itemId: item.id })
      : null;
    if (contractHit) {
      const agreed = contractPriceForLevel(item, contractHit.line, item.pack ? receiveUnit : undefined);
      setUnitPurchasePrice(String(agreed));
      const expiring = isContractExpiringSoon(contractHit.contract, 30);
      setContractNotice(`Contract ${contractHit.contract.contractNo}${expiring ? ' (expiring soon)' : ''}: ${agreed} SAR`);
    } else {
      setUnitPurchasePrice(lastPrice !== null ? String(lastPrice) : '');
      setContractNotice(null);
    }
    // Batch/Lot and Expiry are deliberately NOT prefilled from history: both are printed on the
    // paper being received today, and silently carrying a previous delivery's values over would
    // stock this delivery under the wrong batch/expiry. Selecting an item starts blank — unless
    // the selection came from scanning the pack's own GS1 DataMatrix, whose AI(10)/AI(17) are
    // this delivery's batch/expiry by definition.
    const scannedGs1 = looksLikeGs1(itemQuery) ? parseGs1(itemQuery) : undefined;
    setBatchNo(scannedGs1?.batchNo ?? '');
    setExpiryDate(scannedGs1?.expiryDate ?? '');
    // Sale price carries over from the last purchase record (its batch sale price, else the
    // master price); a first-time item starts blank and mirrors the purchase price as typed.
    const lastBatch = useCatalogStore.getState().batches
      .filter((b) => b.itemId === item.id)
      .sort((a, b) => b.receivedDate.localeCompare(a.receivedDate))[0];
    const carriedSale = lastBatch?.salePriceOverride ?? (item.basePrice > 0 ? item.basePrice : null);
    if (carriedSale !== null && carriedSale !== undefined) {
      setSalePrice(String(carriedSale));
      setSalePriceAuto(false);
    } else {
      setSalePrice('');
      setSalePriceAuto(true);
    }
    // The cashier scanned/typed this item to enter its quantity next - land in Qty, not back in
    // the search box they just used. (Removing the item chip still returns focus to search.)
    qtyRef.current?.focus();
  }

  function submitItemSearch() {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return;
    // An exact barcode/SKU/name wins outright (a scanner types the whole code instantly); otherwise
    // the highlighted suggestion, else the first one - the same "Enter selects" rule as the POS.
    const exact = items.find(
      (i) =>
        i.nameEn.toLowerCase() === q ||
        i.nameAr.trim().toLowerCase() === q ||
        itemCodes(i).some((code) => code.toLowerCase() === q),
    );
    const target = exact ?? (highlightedIndex >= 0 ? itemSuggestions[highlightedIndex] : itemSuggestions[0]);
    if (target) selectItem(target);
  }

  function handleItemSearchKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (itemDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setHighlightedIndex((i) => {
        const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
        if (next < 0) return itemSuggestions.length - 1;
        if (next >= itemSuggestions.length) return 0;
        return next;
      });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      submitItemSearch();
      return;
    }
    if (e.key === 'Escape') setIsItemSearchFocused(false);
  }

  function addLine() {
    if (!lineValid || !selectedItem || !headerReadyForLines) return;
    const line = pricePurchaseLine({
      item: selectedItem,
      qty: Number(qty),
      bonusQty: Number(bonusQty || '0'),
      batchNo: batchNo.trim(),
      expiryDate: itemTracksExpiry(selectedItem) ? expiryDate : null,
      unitPurchasePrice: Number(unitPurchasePrice),
      // Blank sale field (never touched) derives from the purchase price at posting.
      salePrice: salePrice.trim() === '' ? Number(unitPurchasePrice) : Number(salePrice),
      discountTiers: entryTiers,
      packLevel: selectedItem.pack ? receiveUnit : undefined,
    });
    if (editingLineId) {
      // Keep the row's id so React and any later stock reversal still see the same line.
      setLines((ls) => ls.map((existing) => (existing.id === editingLineId ? { ...line, id: editingLineId } : existing)));
    } else {
      setLines((ls) => [...ls, line]);
    }
    resetLineEntry();
    // The next line starts as a scan/search, so put the cursor straight back in the item search.
    itemSearchRef.current?.focus();
  }

  // Load a line back into the entry panel, with its tier rates restored as the whole percentages
  // the user originally typed (0.1667 -> "16.67").
  function beginLineEdit(line: PurchaseLine) {
    setEditingLineId(line.id);
    setSelectedItem(items.find((item) => item.id === line.itemId) ?? null);
    setQty(String(line.qty));
    setBonusQty(line.bonusQty > 0 ? String(line.bonusQty) : '');
    setBatchNo(line.batchNo);
    setExpiryDate(line.expiryDate ?? '');
    setUnitPurchasePrice(String(line.unitPurchasePrice));
    setSalePrice(line.salePrice != null ? String(line.salePrice) : String(line.unitPurchasePrice));
    setSalePriceAuto(line.salePrice == null);
    setReceiveUnit(line.packLevel ?? 'box');
    setDiscountPercent1(formatDiscountInput(line.discount1Percent));
    // A line whose tier-1 amount needed >2 decimals of percent reopens with the amount typed
    // (and the full-precision fraction) intact instead of the rounded mask value.
    setDiscountAmount1(
      maskPercentText(line.discount1Percent) === formatDiscountInput(line.discount1Percent) &&
      Math.abs(line.discount1Percent - discountInputToFraction(formatDiscountInput(line.discount1Percent))) > 0.0000001
        ? formatTierAmountInput(line.discount1Amount)
        : '',
    );
    setDiscountPercent2(formatDiscountInput(line.discount2Percent));
    setDiscountPercent3(formatDiscountInput(line.discount3Percent));
  }

  function saveParty() {
    const input = {
      nameEn: newPartyNameEn.trim(),
      nameAr: newPartyNameAr.trim() || newPartyNameEn.trim(),
      phone: newPartyPhone.trim(),
      // Null when left blank (non-registered party) rather than an empty string, so callers can
      // tell "no VAT number" apart from "number not fetched yet" if that distinction matters later.
      vatNumber: newPartyVat || undefined,
      // GS1 location number from the legacy gln_no field; optional, 13 digits when present.
      glnNo: newPartyGln || undefined,
    };
    const saved = partyType === PARTY_TYPE_FLAG.customer ? addCustomer(input) : addVendor(input);
    setNewPartyOpen(false);
    setNewPartyNameEn('');
    setNewPartyNameAr('');
    setNewPartyPhone('');
    setNewPartyVat('');
    setNewPartyGln('');
    setPartyId(saved.id);
  }

  const newPartyGlnValid = newPartyGln === '' || /^\d{13}$/.test(newPartyGln);
  const newPartyValid = !!newPartyNameEn.trim() && isVatNumberEmptyOrComplete(newPartyVat) && newPartyGlnValid;

  async function post() {
    if (!invoiceHeaderValid || !party) return;
    try {
      // Reserve a server number block on first use (Phase 3); offline the local PUR counter
      // keeps issuing exactly as before.
      if (!editing && !reservedPurchaseRange('purchase')) {
        try {
          const range = await allocateDocumentRange('purchase', 100, 1500);
          reservePurchaseRange('purchase', range.start, range.count);
        } catch {
          // Server unreachable: nextPurchaseNo falls back to the local counter.
        }
      }
      const invoice: PurchaseInvoice = {
        id: editing?.id ?? `pur-${Date.now()}`,
        invoiceNo: editing?.invoiceNo ?? nextPurchaseNo(),
        vendorInvoiceNo: vendorInvoiceNo.trim(),
        // Snapshot which side of the party master this came from (legacy type_flag). The
        // vendor* fields below then describe that party by id/number/name, whichever it is.
        partyType,
        vendorId: party.id,
        // Snapshot the vendor's system number on the posted document: the vendor master row may
        // later be renamed (or even removed), but the invoice must keep showing who it came from.
        vendorNo: party.vendorNo,
        vendorNameAr: party.nameAr,
        vendorNameEn: party.nameEn,
        date,
        costCenterId,
        notes: notes.trim() || undefined,
        // The receipt stamp belongs to the original posting; an edit must not pretend the goods
        // were received again.
        receivedAt: editing?.receivedAt ?? new Date().toISOString(),
        receivedBy: editing?.receivedBy ?? cashierName,
        lines,
        ...totals,
      };
      if (editing) updatePurchaseInvoice(editing.id, invoice);
      else receivePurchaseInvoice(invoice);
      setPosted(invoice);
      setEditing(null);
      setLines([]);
      resetLineEntry();
      setVendorInvoiceNo('');
      setNotes('');
      // Ready for the next document: the item search cannot take focus yet (it stays disabled
      // until a vendor invoice no. is typed), so land in that field - typing it unlocks the
      // search. Deferred a frame so the reset above has rendered before focus moves.
      requestAnimationFrame(() => vendorInvoiceNoRef.current?.focus());
    } catch (err) {
      // The store validates every line and checks the old stock is still on hand before touching
      // anything, so reaching here means nothing moved and the entered form is preserved for retry.
      alertWithSound(String(err));
    }
  }

  // Load a posted invoice into the form. The stock is not reversed until the user saves, so
  // cancelling leaves the original receipt untouched.
  function beginEdit(invoice: PurchaseInvoice) {
    setEditing(invoice);
    setViewing(null);
    setPosted(null);
    resetLineEntry();
    setPartyType(invoice.partyType ?? PARTY_TYPE_FLAG.vendor);
    setPartyId(invoice.vendorId);
    setCostCenterId(invoice.costCenterId);
    setVendorInvoiceNo(invoice.vendorInvoiceNo);
    setDate(invoice.date);
    setNotes(invoice.notes ?? '');
    setLines(invoice.lines);
    setSelectedItem(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function cancelEdit() {
    setEditing(null);
    setLines([]);
    resetLineEntry();
    setVendorInvoiceNo('');
    setNotes('');
  }

  function confirmDelete() {
    if (!deleteTarget) return;
    try {
      deletePurchaseInvoice(deleteTarget.id);
      setDeleteTarget(null);
      setDeleteError(null);
      if (editing?.id === deleteTarget.id) cancelEdit();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  }

  function confirmRepostStock() {
    if (!repostTarget) return;
    try {
      repostPurchaseInvoiceStock(repostTarget.id);
      setPosted(repostTarget);
      setRepostTarget(null);
      setRepostError(null);
      setViewing(null);
    } catch (err) {
      setRepostError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Box>
      <Stack spacing={2}>
        {posted && (
          <Alert severity="success" onClose={() => setPosted(null)}>
            {posted.partyType === PARTY_TYPE_FLAG.customer ? tr("Customer document") : tr("Vendor invoice")}{' '}
            {posted.vendorInvoiceNo} · {posted.invoiceNo} <T>received from</T> {posted.vendorNameEn} - {posted.lines.length} <T>line(s),
            SAR</T> {formatMoney(posted.totalInclVat)} <T>incl. VAT. Stock has been posted.</T>
          </Alert>
        )}

        {editing && (
          <Alert
            severity="info"
            action={<Button color="inherit" size="small" onClick={cancelEdit}><T>Cancel edit</T></Button>}
          >
            <T>Editing</T> {editing.partyType === PARTY_TYPE_FLAG.customer ? tr("customer document") : tr("vendor invoice")}{' '}
            {editing.vendorInvoiceNo} · {editing.invoiceNo} · {editing.vendorNameEn}<T>. Saving reverses the original stock
            receipt and posts the corrected lines; cancelling leaves it untouched.</T>
          </Alert>
        )}

        {/* ---- party (vendor or customer) + document header */}
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}><T>Vendor / Customer & Invoice</T></Typography>
          <Stack spacing={2}>
            {/* Legacy FCODCSVN type_flag switch: a purchase normally comes from a vendor (1), but a
                buy-back / customer return is booked against a real customer account (2). */}
            <FormControlLabel
              control={
                <Checkbox
                  checked={partyType === PARTY_TYPE_FLAG.customer}
                  onChange={(e) => {
                    setPartyType(e.target.checked ? PARTY_TYPE_FLAG.customer : PARTY_TYPE_FLAG.vendor);
                    setPartyId('');
                    setNewPartyOpen(false);
                  }}
                />
              }
              label={tr('Customer (type_flag = 2) — unchecked means vendor (type_flag = 1)')}
            />
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <Autocomplete
                fullWidth
                sx={{ flex: 1, minWidth: 0 }}
                options={partyOptions}
                value={selectedParty}
                onChange={(_, value) => setPartyId(value?.id ?? '')}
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
                        {!p.isActive ? tr("· inactive") : ''}
                      </Typography>
                    </Box>
                  </li>
                )}
                noOptionsText={`No ${partyType === PARTY_TYPE_FLAG.customer ? 'customers' : 'vendors'} found`}
                disabled={newPartyOpen}
                renderInput={(params) => (
                  <TextField
                    {...params}
                    label={partyType === PARTY_TYPE_FLAG.customer ? 'Search customer' : 'Search vendor'}
                    placeholder={tr('Name, no, VAT, GLN or phone')}
                    size="small"
                  />
                )}
              />
              <Button
                variant={newPartyOpen ? 'text' : 'outlined'}
                size="small"
                sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                startIcon={<AddIcon />}
                onClick={() => { setNewPartyOpen((o) => !o); setPartyId(''); }}
              >
                {partyType === PARTY_TYPE_FLAG.customer ? tr("New customer") : tr("New vendor")}
              </Button>
            </Stack>

            {newPartyOpen && (
              <Paper variant="outlined" sx={{ p: 2 }}>
                <Stack spacing={1.5}>
                  {/* The party number is system-assigned (VEN-/CUS-000001...), never typed. Showing
                      the preview here makes it obvious the number exists before saving, while
                      addVendor/addCustomer remains the only place that actually assigns it - so two
                      users saving at once can never pick the same number. */}
                  <TextField
                    label={partyType === PARTY_TYPE_FLAG.customer ? 'Customer No.' : 'Vendor No.'}
                    value={partyType === PARTY_TYPE_FLAG.customer ? nextCustomerNo() : nextVendorNo()}
                    size="small"
                    fullWidth
                    slotProps={{ input: { readOnly: true } }}
                    helperText={`Assigned automatically when the ${partyType === PARTY_TYPE_FLAG.customer ? 'customer' : 'vendor'} is saved.`}
                  />
                  <TextField
                    label={partyType === PARTY_TYPE_FLAG.customer ? 'Customer name (English)' : 'Vendor name (English)'}
                    value={newPartyNameEn}
                    onChange={(e) => setNewPartyNameEn(e.target.value)}
                    size="small"
                    fullWidth
                  />
                  <TextField
                    label={`${partyType === PARTY_TYPE_FLAG.customer ? 'Customer' : 'Vendor'} name (Arabic - عربي, optional)`}
                    value={newPartyNameAr}
                    onChange={(e) => setNewPartyNameAr(e.target.value)}
                    size="small"
                    dir="rtl"
                    fullWidth
                  />
                  <TextField label={tr('Phone')} value={newPartyPhone} onChange={(e) => setNewPartyPhone(e.target.value)} size="small" fullWidth />
                  {/* VAT is OPTIONAL (blank is legal for a non-registered party) but when typed
                      it is exactly 15 digits (KSA rule). onChange sanitizes as you type, so a
                      16th digit is simply not accepted and letters/spaces never get in; the error
                      message counts the digits entered so a short number is obvious before save,
                      and Save is disabled until it is complete or cleared. */}
                  <TextField
                    label={tr('VAT number (optional)')}
                    value={newPartyVat}
                    onChange={(e) => setNewPartyVat(cleanVatNumberInput(e.target.value))}
                    size="small"
                    type="text"
                    error={newPartyVat !== '' && !isVatNumberComplete(newPartyVat)}
                    helperText={
                      newPartyVat !== '' && !isVatNumberComplete(newPartyVat)
                        ? `VAT no. has 15 digits — ${newPartyVat.length}/15 entered.`
                        : newPartyVat === ''
                          ? `Leave empty if the ${partyType === PARTY_TYPE_FLAG.customer ? 'customer' : 'vendor'} has no VAT number; if entered, it must be 15 digits.`
                          : "From the party's own invoice - verify before paying recoverable input tax."
                    }
                    slotProps={{ htmlInput: { maxLength: 15, inputMode: 'numeric' } }}
                    fullWidth
                  />
                  {/* Legacy gln_no: the party's GS1 location number. Optional, but a typed value
                      must be 13 digits - the same rule the full Vendor master form enforces. */}
                  <TextField
                    label={tr('GLN (optional)')}
                    value={newPartyGln}
                    onChange={(e) => setNewPartyGln(e.target.value.replace(/\D/g, '').slice(0, 13))}
                    size="small"
                    error={!newPartyGlnValid}
                    helperText={
                      !newPartyGlnValid
                        ? `GLN has 13 digits — ${newPartyGln.length}/13 entered.`
                        : newPartyGln === ''
                          ? '13-digit GS1 location number, if the party has one.'
                          : 'From the legacy party file - also searchable on invoices.'
                    }
                    slotProps={{ htmlInput: { maxLength: 13, inputMode: 'numeric' } }}
                    fullWidth
                  />
                  <Button variant="contained" size="small" disabled={!newPartyValid} onClick={saveParty} sx={{ alignSelf: 'flex-start' }}>
                    {partyType === PARTY_TYPE_FLAG.customer ? tr("Save customer") : tr("Save vendor")}
                  </Button>
                </Stack>
              </Paper>
            )}

            {party && partyType === PARTY_TYPE_FLAG.vendor && !newPartyOpen && (
              <Typography variant="caption" color="text.secondary">
                {party.vendorNo} · {party.nameAr} <T>· Phone</T> {party.phone} <T>· VAT</T> {party.vatNumber || '—'}
                {party.glnNo ? `${tr(" · GLN ")}${party.glnNo}` : ''}
              </Typography>
            )}
            {party && partyType === PARTY_TYPE_FLAG.customer && (
              <Typography variant="caption" color="text.secondary">
                <T>Customer account ·</T> {party.vendorNo} · {party.nameAr} <T>· Phone</T> {party.phone} <T>· VAT</T> {party.vatNumber || '—'}
                {party.glnNo ? `${tr(" · GLN ")}${party.glnNo}` : ''}
                {party.category ? ` · ${party.category}` : ''}
              </Typography>
            )}

            <Stack direction="row" spacing={1.5}>
              <TextField
                inputRef={vendorInvoiceNoRef}
                label={partyType === PARTY_TYPE_FLAG.customer ? 'Customer document no' : "Vendor's invoice no"}
                value={vendorInvoiceNo}
                onChange={(e) => setVendorInvoiceNo(e.target.value)}
                size="small"
                helperText={
                  partyType === PARTY_TYPE_FLAG.customer
                    ? "The reference printed on the customer's own document - used to detect double-posting."
                    : "The number printed on the vendor's paper invoice - used to detect double-posting."
                }
                fullWidth
              />
              <TextField
                label={tr('Invoice seq.')}
                value={editing?.invoiceNo ?? nextPurchaseNo()}
                size="small"
                helperText={tr('System-assigned PUR number - separate from the vendor\'s own document no.')}
                slotProps={{ input: { readOnly: true } }}
                fullWidth
              />
              <TextField
                label={tr('Invoice date')}
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                size="small"
                error={invoiceDateInvalid}
                helperText={invoiceDateInvalid ? 'Use a real date in YYYY-MM-DD format' : undefined}
                slotProps={{ htmlInput: ISO_DATE_BOUNDS, inputLabel: { shrink: true } }}
                fullWidth
              />
            </Stack>
            {duplicateVendorInvoice && (
              <Alert severity="warning" icon={false}>
                <T>A purchase invoice from this</T> {partyType === PARTY_TYPE_FLAG.customer ? 'customer' : 'vendor'} <T>with this
                number was already received - receiving it again would double the stock. Check the history below.</T>
              </Alert>
            )}
            <TextField
              label={tr('Notes (optional)')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              size="small"
              fullWidth
            />
            <Select
              inputProps={{ 'aria-label': 'Cost center' }}
              value={costCenterId ?? ''}
              onChange={(e) => setCostCenterId(e.target.value || undefined)}
              displayEmpty
              size="small"
              sx={{ maxWidth: 420 }}
            >
              <MenuItem value="">
                <em><T>No cost center (unassigned exception)</T></em>
              </MenuItem>
              {postingCenters.map((c) => (
                <MenuItem key={c.id} value={c.id}>{c.code} — {c.nameEn}</MenuItem>
              ))}
            </Select>
            <Typography variant="caption" color="text.secondary">
              <T>Attributed branch/department for this invoice (defaults to this register's branch).</T>
            </Typography>
          </Stack>
        </Paper>

        {/* ---- line entry */}
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 2 }}><T>Add Line</T></Typography>
          {!headerReadyForLines && (
            <Alert severity="info" sx={{ mb: 2 }}>
              <T>Select the</T> {partyType === PARTY_TYPE_FLAG.customer ? 'customer' : 'vendor'} <T>and enter the</T>{' '}
              {partyType === PARTY_TYPE_FLAG.customer ? tr("customer document no") : tr("vendor's invoice no")} <T>above
              before adding lines — every line must belong to an identified document.</T>
            </Alert>
          )}
          <Stack spacing={2}>
            <Box sx={{ position: 'relative' }}>
              <TextField
                inputRef={itemSearchRef}
                fullWidth
                label={tr('Scan barcode or type item name / SKU, then Enter')}
                size="small"
                value={itemQuery}
                disabled={!headerReadyForLines}
                onChange={(e) => {
                  setItemQuery(e.target.value);
                  setHighlightedIndex(-1);
                }}
                onFocus={() => setIsItemSearchFocused(true)}
                onBlur={() => setIsItemSearchFocused(false)}
                onKeyDown={handleItemSearchKeyDown}
              />
              {itemDropdownOpen && (
                <Paper
                  elevation={4}
                  sx={{ position: 'absolute', top: '100%', insetInlineStart: 0, insetInlineEnd: 0, zIndex: 20, mt: 0.5, maxHeight: 320, overflow: 'auto' }}
                >
                  <List dense disablePadding>
                    {itemSuggestions.map((item, i) => (
                      <ListItemButton
                        key={item.id}
                        selected={i === highlightedIndex}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => selectItem(item)}
                      >
                        <ListItemText
                          primary={item.nameEn}
                          secondary={`${item.nameAr} · ${itemCodes(item).join(' / ')}`}
                        />
                        <Chip
                          size="small"
                          label={item.vatRate > 0 ? `VAT ${(item.vatRate * 100).toFixed(0)}%` : 'Zero-rated'}
                          color={item.vatRate > 0 ? 'default' : 'success'}
                          variant="outlined"
                        />
                      </ListItemButton>
                    ))}
                  </List>
                </Paper>
              )}
            </Box>
            {selectedItem && (
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                <Chip
                  label={`${selectedItem.nameEn} · ${selectedItem.nameAr}`}
                  color="primary"
                  variant="outlined"
                  onDelete={() => {
                    setSelectedItem(null);
                    setUnitPurchasePrice('');
    setContractNotice(null);
                    setExpiryDate('');
                    itemSearchRef.current?.focus();
                  }}
                />
                <Typography variant="caption" color="text.secondary">
                  {itemCodes(selectedItem).join(' / ')}
                </Typography>
              </Stack>
            )}
            <Stack direction="row" spacing={1.5}>
              {selectedItem?.pack && (
                <FormControl size="small" sx={{ minWidth: 130 }}>
                  <InputLabel id="purchase-unit-label"><T>Invoice unit</T></InputLabel>
                  <Select
                    labelId="purchase-unit-label"
                    label={tr('Invoice unit')}
                    value={receiveUnit}
                    disabled={!headerReadyForLines}
                    onChange={(e) => {
                      const next = e.target.value as PackLevel;
                      setReceiveUnit(next);
                      // Re-express the default price in the newly chosen unit (the owner can still
                      // overwrite the field afterwards).
                      if (selectedItem) {
                        const contractHit = (partyType === 1 && partyId)
                          ? findContractPrice({ contracts: useContractStore.getState().contracts, supplierId: partyId, itemId: selectedItem.id })
                          : null;
                        if (contractHit) {
                          const agreed = contractPriceForLevel(selectedItem, contractHit.line, next);
                          setUnitPurchasePrice(String(agreed));
                          const expiring = isContractExpiringSoon(contractHit.contract, 30);
                          setContractNotice(`Contract ${contractHit.contract.contractNo}${expiring ? ' (expiring soon)' : ''}: ${agreed} SAR`);
                        } else {
                          const lastPrice = lastPurchaseUnitPrice(selectedItem, invoices, next, editing?.id)
                            ?? lastBatchPurchasePrice(selectedItem, useCatalogStore.getState().batches, next);
                          if (lastPrice !== null) setUnitPurchasePrice(String(lastPrice));
                          setContractNotice(null);
                        }
                      }
                    }}
                  >
                    {purchasePackLevels(selectedItem.pack).map((level) => (
                      <MenuItem key={level} value={level}>{PACK_LEVEL_LABEL_PLURAL[level]}</MenuItem>
                    ))}
                  </Select>
                </FormControl>
              )}
              <TextField
                inputRef={qtyRef}
                label={selectedItem?.pack ? `Qty (paid, ${PACK_LEVEL_LABEL_PLURAL[receiveUnit].toLowerCase()})` : 'Qty (paid)'}
                type="number"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                size="small"
                disabled={!headerReadyForLines}
                helperText={selectedItem?.pack ? 'Stock converts to tablets on posting' : 'Chargeable units'}
                fullWidth
              />
              <TextField
                label={tr('Bonus (free)')}
                type="number"
                value={bonusQty}
                onChange={(e) => setBonusQty(e.target.value)}
                size="small"
                disabled={!headerReadyForLines}
                helperText={tr('Free goods, never priced or taxed')}
                fullWidth
              />
            </Stack>
            <Stack direction="row" spacing={1.5}>
              <TextField label={tr('Batch / Lot No.')} value={batchNo} onChange={(e) => setBatchNo(e.target.value)} size="small" disabled={!headerReadyForLines} fullWidth />
              <TextField
                label={
                  selectedItem && !itemTracksExpiry(selectedItem)
                    ? 'Expiry Date (none)'
                    : 'Expiry Date'
                }
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                size="small"
                disabled={!headerReadyForLines || (!!selectedItem && !itemTracksExpiry(selectedItem))}
                required={!selectedItem || itemTracksExpiry(selectedItem)}
                error={expiryDateInvalid}
                helperText={
                  expiryDateInvalid
                    ? 'Use a real date in YYYY-MM-DD format'
                    : selectedItem && !itemTracksExpiry(selectedItem)
                      ? 'Item Master marks this item as having no expiry'
                      : undefined
                }
                slotProps={{ htmlInput: ISO_DATE_BOUNDS, inputLabel: { shrink: true } }}
                fullWidth
              />
            </Stack>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start' }}>
              <TextField
                label={tr('Unit purchase price (excl. VAT)')}
                type="number"
                value={unitPurchasePrice}
                onChange={(e) => {
                  setUnitPurchasePrice(e.target.value);
                  if (salePriceAuto) setSalePrice(e.target.value);
                }}
                size="small"
                disabled={!headerReadyForLines}
                required
                helperText={
                  contractNotice
                    ?? (selectedItem && Number(unitPurchasePrice) <= 0
                      ? 'Required — defaults to the last purchase price'
                      : 'Defaults to the last purchase price')
                }
                slotProps={{ htmlInput: { step: '0.001', min: 0 }, ...(contractNotice ? { formHelperText: { sx: { color: 'success.main', fontWeight: 600 } } } : {}) }}
                fullWidth
              />
              <TextField
                label={tr('Sale Price')}
                type="number"
                value={salePrice}
                onChange={(e) => { setSalePrice(e.target.value); setSalePriceAuto(false); }}
                size="small"
                disabled={!headerReadyForLines}
                helperText={salePriceAuto ? tr('Defaults to purchase price') : tr('From last purchase record')}
                slotProps={{
                  htmlInput: { step: '0.001', min: 0 },
                  input: {
                    endAdornment: (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          edge="end"
                          disabled={!headerReadyForLines || !selectedItem}
                          aria-label={tr('VAT price calculator')}
                          onClick={(e) => openVatPopover(e.currentTarget)}
                        >
                          <CalculateOutlinedIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ),
                  },
                }}
                fullWidth
              />
              <TextField
                label={tr('Unit cost (computed)')}
                value={lineValid ? formatUnitPrice(entryUnitCost) : ''}
                disabled
                size="small"
                helperText={tr('Per unit received (paid + bonus), after discounts')}
                fullWidth
              />
            </Stack>
            {/* VAT price popover: one column - ex-VAT price, VAT amount, incl-VAT price. Either
                price is editable and the other two figures follow at the item's own VAT rate;
                Apply writes the ex-VAT price into the Sale Price field above. */}
            <Popover
              open={!!vatAnchorEl}
              anchorEl={vatAnchorEl}
              onClose={() => setVatAnchorEl(null)}
              anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
              transformOrigin={{ vertical: 'top', horizontal: 'right' }}
            >
              <Stack spacing={1.25} sx={{ p: 2, width: 270 }}>
                <Typography variant="subtitle2">
                  {tr('Sale price & VAT')} — {Math.round(saleVatRate * 100)}%
                </Typography>
                <TextField
                  label={tr('Sale price (excl. VAT)')}
                  type="number"
                  size="small"
                  value={vatExcl}
                  onChange={(e) => onVatExclChange(e.target.value)}
                  slotProps={{ htmlInput: { step: '0.001', min: 0, 'aria-label': tr('Sale price (excl. VAT)') } }}
                  fullWidth
                />
                <TextField
                  label={`${tr('VAT amount')} (${Math.round(saleVatRate * 100)}%)`}
                  value={vatAmountDisplay}
                  size="small"
                  disabled
                  slotProps={{ htmlInput: { readOnly: true, 'aria-label': tr('VAT amount') } }}
                  fullWidth
                />
                <TextField
                  label={tr('Sale price (incl. VAT)')}
                  type="number"
                  size="small"
                  value={vatIncl}
                  onChange={(e) => onVatInclChange(e.target.value)}
                  slotProps={{ htmlInput: { step: '0.001', min: 0, 'aria-label': tr('Sale price (incl. VAT)') } }}
                  fullWidth
                />
                <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                  <Button size="small" onClick={() => setVatAnchorEl(null)}><T>Cancel</T></Button>
                  <Button size="small" variant="contained" disabled={!vatExclValid} onClick={applyVatPopover}>
                    {tr('Apply')}
                  </Button>
                </Stack>
              </Stack>
            </Popover>
            {/* All three vendor discount tiers are always shown, like the legacy screen's
                em_11-1..3 masks. They cascade: #1 comes off the paid gross, #2 off what is left,
                #3 off what is left after that - so any subset can be used without re-laying out
                the form. Empty = 0 for that tier. Each field now carries its own money read-out so
                the percentage can be checked against the vendor's paper before the line is added. */}
            <Typography variant="caption" color="text.secondary">
              <T>Enter percentages (16.67% = 0.1667). Tiers cascade: #1 off the paid gross, #2 off what&apos;s
              left, #3 off what&apos;s left after that.</T>
            </Typography>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <Stack spacing={1} sx={{ flex: '1 1 190px', minWidth: 190 }}>
                <DiscountInput
                  label={tr('Discount 1')}
                  value={tier1FromAmount ? maskPercentText(entryTiers[0]) : discountPercent1}
                  onChange={(value) => {
                    // Typing the percent makes the percent the source: clear the amount so the
                    // cascade rides the typed percent exactly, and any live amount afterwards
                    // is only the derived read-out shown under the field.
                    setDiscountPercent1(value);
                    setDiscountAmount1('');
                  }}
                  size="small"
                  disabled={!headerReadyForLines}
                />
                <TextField
                  label={tr('Value off #1 (SAR)')}
                  type="number"
                  value={tier1FromAmount ? discountAmount1 : (linePreview ? formatTierAmountInput(linePreview.tierAmounts[0]) : '')}
                  placeholder="0.00"
                  size="small"
                  disabled={!headerReadyForLines}
                  onChange={(e) => {
                    setDiscountAmount1(e.target.value);
                    const n = Number(e.target.value);
                    setDiscountPercent1(
                      e.target.value.trim() !== '' && Number.isFinite(n) && entryGross > 0
                        ? maskPercentText(tier1AmountToFraction(n, entryGross))
                        : '',
                    );
                  }}
                  slotProps={{ htmlInput: { step: '0.001', min: 0, 'aria-label': tr('Value off #1 (SAR)') } }}
                  fullWidth
                />
              </Stack>
              <Stack spacing={1} sx={{ flex: '1 1 190px', minWidth: 190 }}>
                <DiscountInput
                  label={tr('Discount 2')}
                  value={discountPercent2}
                  onChange={setDiscountPercent2}
                  size="small"
                  disabled={!headerReadyForLines}
                />
                <TextField
                  label={tr('Value off #2 (SAR)')}
                  value={linePreview ? formatMoney(linePreview.tierAmounts[1]) : ''}
                  placeholder="0.00"
                  size="small"
                  disabled
                  fullWidth
                />
              </Stack>
              <Stack spacing={1} sx={{ flex: '1 1 190px', minWidth: 190 }}>
                <DiscountInput
                  label={tr('Discount 3')}
                  value={discountPercent3}
                  onChange={setDiscountPercent3}
                  size="small"
                  disabled={!headerReadyForLines}
                />
                <TextField
                  label={tr('Value off #3 (SAR)')}
                  value={linePreview ? formatMoney(linePreview.tierAmounts[2]) : ''}
                  placeholder="0.00"
                  size="small"
                  disabled
                  fullWidth
                />
              </Stack>
            </Stack>
            {/* The money the vendor will actually ask for: this line's net, the VAT its item rate
                adds, the line total, and the invoice total including every line already added. */}
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <TextField
                label={tr('Line net (excl. VAT)')}
                value={linePreview ? formatMoney(linePreview.netExclVat) : ''}
                placeholder="0.00"
                size="small"
                disabled
                sx={{ flex: '1 1 170px' }}
              />
              <TextField
                label={
                  selectedItem && selectedItem.vatRate > 0
                    ? `Input VAT (${(selectedItem.vatRate * 100).toFixed(0)}%)`
                    : selectedItem
                      ? 'Input VAT (zero-rated)'
                      : 'Input VAT'
                }
                value={linePreview ? formatMoney(linePreview.vatAmount) : ''}
                placeholder="0.00"
                size="small"
                disabled
                sx={{ flex: '1 1 170px' }}
              />
              <TextField
                label={tr('Line total (incl. VAT)')}
                value={linePreview ? formatMoney(linePreview.totalInclVat) : ''}
                placeholder="0.00"
                size="small"
                disabled
                sx={{ flex: '1 1 170px' }}
              />
              <TextField
                label={tr('Invoice total (incl. VAT, SAR)')}
                value={formatMoney(totals.totalInclVat)}
                size="small"
                disabled
                sx={{ flex: '1 1 170px' }}
              />
            </Stack>
            <Stack direction="row" spacing={1}>
              <Button variant="outlined" startIcon={<AddIcon />} disabled={!lineValid || !headerReadyForLines} onClick={addLine}>
                {editingLineId ? tr("Update line") : tr("Add line to invoice")}
              </Button>
              {editingLineId && (
                <Button color="inherit" onClick={resetLineEntry}><T>Cancel line edit</T></Button>
              )}
              {!lineValid && headerReadyForLines && (
                <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'center' }}>
                  <T>{expiryRequired
                    ? 'Complete item, qty, batch, expiry and purchase price to enable this button.'
                    : 'Complete item, qty, batch and purchase price to enable this button.'}</T>
                </Typography>
              )}
            </Stack>

            {lines.length > 0 && (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell><T>Item</T></TableCell>
                      <TableCell align="right"><T>Qty</T></TableCell>
                      <TableCell><T>Batch</T></TableCell>
                      <TableCell><T>Expiry</T></TableCell>
                      <TableCell align="right"><T>Unit price</T></TableCell>
                      <TableCell align="right"><T>Unit cost</T></TableCell>
                      <TableCell align="right"><T>Sale Price</T></TableCell>
                      <TableCell align="right"><T>Discount 1</T></TableCell>
                      <TableCell align="right"><T>Discount 2</T></TableCell>
                      <TableCell align="right"><T>Discount 3</T></TableCell>
                      <TableCell align="right"><T>Net (excl. VAT)</T></TableCell>
                      <TableCell align="right"><T>Input VAT</T></TableCell>
                      <TableCell align="right"><T>Total</T></TableCell>
                      <TableCell />
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {lines.map((l) => (
                      <TableRow key={l.id}>
                        <TableCell>{l.itemNameEn}</TableCell>
                        <TableCell align="right">
                          {formatQty(l.qty)}
                          {l.bonusQty > 0 && (
                            <Typography variant="caption" color="text.secondary"> + {formatQty(l.bonusQty)} <T>bonus</T></Typography>
                          )}
                        </TableCell>
                        <TableCell>{l.batchNo}</TableCell>
                        <TableCell>{l.expiryDate ?? '—'}</TableCell>
                        <TableCell align="right">{formatUnitPrice(l.unitPurchasePrice)}</TableCell>
                        <TableCell align="right">
                          {formatUnitPrice(lineUnitCost(l))}
                          {l.bonusQty > 0 && (
                            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                              <T>paid-unit</T> {formatUnitPrice(l.unitCostPrice)}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell align="right">{formatUnitPrice(l.salePrice ?? l.unitPurchasePrice)}</TableCell>
                        <TableCell align="right">
                          <LineDiscount percent={l.discount1Percent} amount={l.discount1Amount} />
                        </TableCell>
                        <TableCell align="right">
                          <LineDiscount percent={l.discount2Percent} amount={l.discount2Amount} />
                        </TableCell>
                        <TableCell align="right">
                          <LineDiscount percent={l.discount3Percent} amount={l.discount3Amount} />
                        </TableCell>
                        <TableCell align="right">{formatMoney(l.netExclVat)}</TableCell>
                        <TableCell align="right">{formatMoney(l.vatAmount)}</TableCell>
                        <TableCell align="right">{formatMoney(l.totalInclVat)}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          <IconButton size="small" color="primary" onClick={() => beginLineEdit(l)} aria-label={tr('Modify line')}>
                            <EditOutlinedIcon fontSize="small" />
                          </IconButton>
                          <IconButton
                            size="small"
                            color="error"
                            onClick={() => {
                              setLines((ls) => ls.filter((x) => x.id !== l.id));
                              if (editingLineId === l.id) resetLineEntry();
                            }}
                            aria-label={tr('Remove line')}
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

            {lines.length > 0 && (
              <Box sx={{ alignSelf: 'flex-end', minWidth: 300 }}>
                <Stack spacing={0.5} sx={{ border: '1px solid', borderColor: 'divider', borderRadius: 1, p: 1.5 }}>
                  <Row label={tr('Subtotal (excl. VAT)')} value={formatMoney(totals.subtotalExclVat)} />
                  <Row label={tr('Purchase discounts')} value={`-${formatMoney(totals.totalDiscount)}`} />
                  {totals.totalBonusValue > 0 && (
                    <Row
                      label={tr('Bonus goods (free - not charged or taxed)')}
                      value={formatMoney(totals.totalBonusValue)}
                    />
                  )}
                  <Row label={tr('Net before VAT')} value={formatMoney(totals.netExclVat)} />
                  {totals.vatByRate.map((b) => (
                    <Row
                      key={b.rate}
                      label={`${tr('Input VAT ')}${b.rate > 0 ? `(${(b.rate * 100).toFixed(0)}%)` : tr('(zero-rated)')}`}
                      value={formatMoney(b.vatAmount)}
                    />
                  ))}
                  <Divider />
                  <Row label={tr('Total incl. VAT (SAR)')} value={formatMoney(totals.totalInclVat)} bold />
                </Stack>
              </Box>
            )}
          </Stack>
        </Paper>

        <Stack direction="row" spacing={1.5}>
          <Button
            variant="contained"
            size="large"
            onClick={post}
            disabled={!invoiceHeaderValid}
          >
            {editing
              ? `${tr("Save changes to ")}${editing.invoiceNo} (${lines.length} line${lines.length === 1 ? '' : 's'}${tr(") · SAR ")}${formatMoney(totals.totalInclVat)}`
              : `${tr("Receive into stock (")}${lines.length} line${lines.length === 1 ? '' : 's'}${tr(") · SAR ")}${formatMoney(totals.totalInclVat)}`}
          </Button>
          {editing && (
            <Button size="large" color="inherit" onClick={cancelEdit}>
              <T>Cancel</T>
            </Button>
          )}
        </Stack>

        {/* ---- posted history */}
        <Paper variant="outlined" sx={{ p: 3 }}>
          <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 2 }}>
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
              <ReceiptLongIcon sx={{ color: '#1565c0' }} fontSize="small" />
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Posted Invoices</T></Typography>
            </Stack>
            <TextField
              size="small"
              label={tr('Search posted invoices')}
              placeholder={tr('e.g. PUR-000001')}
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              sx={{ width: 320 }}
            />
          </Stack>
          {filteredInvoices.length > 0 && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
              <T>Showing latest</T> {visibleInvoices.length} <T>of</T> {filteredInvoices.length} <T>posted invoices</T>
              {historyFilter.trim() ? `${tr("matching “")}${historyFilter.trim()}”` : ''}.
            </Typography>
          )}
          {/* Returns are posted documents too, but they are not purchases: editing or deleting one
              through this form would move stock in the wrong direction. They live on the Purchase
              Returns tab and are filtered out here. */}
          {purchaseInvoices.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              <T>No purchase invoices posted yet.</T>
            </Typography>
          ) : filteredInvoices.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              <T>No posted invoices match “</T>{historyFilter.trim()}”.
            </Typography>
          ) : (
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Vendor / customer doc. no</T></TableCell>
                    <TableCell><T>Party No.</T></TableCell>
                    <TableCell><T>Invoice seq.</T></TableCell>
                    <TableCell><T>Date</T></TableCell>
                    <TableCell><T>Center</T></TableCell>
                    <TableCell align="right"><T>Lines</T></TableCell>
                    <TableCell align="right"><T>Total (SAR)</T></TableCell>
                    <TableCell align="right"><T>Input VAT</T></TableCell>
                    <TableCell />
                  </TableRow>
                </TableHead>
                <TableBody>
                  {visibleInvoices.map((inv) => (
                    <TableRow key={inv.id}>
                      <TableCell>{inv.vendorInvoiceNo}</TableCell>
                      <TableCell>
                        {/* Invoices posted before party numbering existed have no snapshot; fall
                            back to the current master row so history still reads consistently.
                            Both sides now carry a number (VEN- for a vendor, CUS- for a customer). */}
                        {inv.vendorNo ?? vendors.find((v) => v.id === inv.vendorId)?.vendorNo ?? '—'}
                      </TableCell>
                      <TableCell>{inv.invoiceNo}</TableCell>
                      <TableCell>{inv.date}</TableCell>
                      <TableCell>
                        {inv.costCenterId
                          ? centers.find((c) => c.id === inv.costCenterId)?.code ?? '—'
                          : '—'}
                      </TableCell>
                      <TableCell align="right">{inv.lines.length}</TableCell>
                      <TableCell align="right">{formatMoney(inv.totalInclVat)}</TableCell>
                      <TableCell align="right">{formatMoney(inv.totalVatAmount)}</TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <IconButton size="small" color="info" onClick={() => setViewing(inv)} aria-label={tr('View invoice')}>
                          <VisibilityIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="primary"
                          onClick={() => setPrinting(inv)}
                          aria-label={tr('Print purchase invoice')}
                        >
                          <PrintIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="secondary"
                          onClick={() => setLabeling(inv)}
                          aria-label={tr('Print barcode labels')}
                        >
                          <QrCode2OutlinedIcon fontSize="small" />
                        </IconButton>
                        <ExportPurchaseInvoiceMenu invoice={inv} onPdf={(i) => setPrinting(i)} />
                        <IconButton
                          size="small"
                          color="primary"
                          onClick={() => beginEdit(inv)}
                          aria-label={tr('Modify purchase invoice')}
                        >
                          <EditOutlinedIcon fontSize="small" />
                        </IconButton>
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => { setDeleteError(null); setDeleteTarget(inv); }}
                          aria-label={tr('Delete purchase invoice')}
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
            <ReceiptLongIcon color="primary" fontSize="small" />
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
                  label={viewing.partyType === PARTY_TYPE_FLAG.customer ? 'Customer' : 'Vendor'}
                  sx={{ mr: 1 }}
                />
                {viewing.vendorNo ?? vendors.find((v) => v.id === viewing.vendorId)?.vendorNo ?? '—'}
                {' · '}
                {viewing.vendorNameAr}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {viewing.partyType === PARTY_TYPE_FLAG.customer ? tr("Customer document no") : tr("Vendor invoice no")}:{' '}
                <strong>{viewing.vendorInvoiceNo}</strong>
              </Typography>
              <Typography variant="caption" color="text.secondary">
                {viewing.vendorNameEn} · {viewing.date} <T>· received by</T> {viewing.receivedBy}
                {viewing.notes ? ` · ${viewing.notes}` : ''}
              </Typography>
              <Divider />
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Item</T></TableCell>
                    <TableCell align="right"><T>Qty</T></TableCell>
                    <TableCell><T>Batch / expiry</T></TableCell>
                    <TableCell align="right"><T>Unit price</T></TableCell>
                    <TableCell align="right"><T>Unit cost</T></TableCell>
                    <TableCell align="right"><T>Sale Price</T></TableCell>
                    <TableCell align="right"><T>Discount 1</T></TableCell>
                    <TableCell align="right"><T>Discount 2</T></TableCell>
                    <TableCell align="right"><T>Discount 3</T></TableCell>
                    <TableCell align="right"><T>Total</T></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {viewing.lines.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>{l.itemNameEn}</TableCell>
                      <TableCell align="right">
                        {formatQty(l.qty)}
                        {l.bonusQty > 0 && (
                          <Typography variant="caption" color="text.secondary"> + {formatQty(l.bonusQty)} <T>bonus</T></Typography>
                        )}
                      </TableCell>
                      <TableCell>{l.batchNo} · {l.expiryDate ?? '—'}</TableCell>
                      <TableCell align="right">{formatUnitPrice(l.unitPurchasePrice)}</TableCell>
                      <TableCell align="right">
                        {formatUnitPrice(lineUnitCost(l))}
                        {l.bonusQty > 0 && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            <T>paid-unit</T> {formatUnitPrice(l.unitCostPrice)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell align="right">{formatUnitPrice(l.salePrice ?? l.unitPurchasePrice)}</TableCell>
                      <TableCell align="right">
                        <LineDiscount percent={l.discount1Percent} amount={l.discount1Amount} />
                      </TableCell>
                      <TableCell align="right">
                        <LineDiscount percent={l.discount2Percent} amount={l.discount2Amount} />
                      </TableCell>
                      <TableCell align="right">
                        <LineDiscount percent={l.discount3Percent} amount={l.discount3Amount} />
                      </TableCell>
                      <TableCell align="right">{formatMoney(l.totalInclVat)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Divider />
              <Row label={tr('Subtotal (excl. VAT)')} value={formatMoney(viewing.subtotalExclVat)} />
              <Row label={tr('Purchase discounts')} value={`-${formatMoney(viewing.totalDiscount)}`} />
              {viewing.totalBonusValue > 0 && (
                <Row label={tr('Bonus goods (free - not charged or taxed)')} value={formatMoney(viewing.totalBonusValue)} />
              )}
              {viewing.vatByRate.map((b) => (
                <Row
                  key={b.rate}
                  label={`${tr('Input VAT ')}${b.rate > 0 ? `(${(b.rate * 100).toFixed(0)}%)` : tr('(zero-rated)')}`}
                  value={formatMoney(b.vatAmount)}
                />
              ))}
              <Row label={tr('Total incl. VAT (SAR)')} value={formatMoney(viewing.totalInclVat)} bold />
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          {viewing && (
            <ExportPurchaseInvoiceMenu
              invoice={viewing}
              onPdf={(i) => { setPrinting(i); setViewing(null); }}
              renderButton={(open) => (
                <Button
                  variant="outlined"
                  color="success"
                  startIcon={<SaveOutlinedIcon />}
                  onClick={(e) => open(e.currentTarget)}
                >
                  <T>Save / export</T>
                </Button>
              )}
            />
          )}
          <Button
            variant="outlined"
            color="secondary"
            startIcon={<QrCode2OutlinedIcon />}
            onClick={() => {
              setLabeling(viewing);
              setViewing(null);
            }}
          >
            <T>Barcode labels</T>
          </Button>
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
            color="info"
            startIcon={<ReplayOutlinedIcon />}
            onClick={() => { if (viewing) { setRepostError(null); setRepostTarget(viewing); } }}
          >
            <T>Repost stock</T>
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
              <T>This removes the invoice from history and takes its received stock back out of the
              batches it created.</T>
            </Typography>
            <Typography variant="body2" color="text.secondary">
              <T>If any of that delivery has already been sold or moved, deletion is refused - post a
              purchase return / credit note instead.</T>
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setDeleteTarget(null)}><T>Cancel</T></Button>
          <Button color="error" variant="contained" onClick={confirmDelete}><T>Delete Invoice</T></Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!repostTarget} onClose={() => setRepostTarget(null)} maxWidth="xs" fullWidth>
        <DialogTitle><T>Repost stock</T> {repostTarget?.invoiceNo}?</DialogTitle>
        <DialogContent>
          <Stack spacing={1.5} sx={{ mt: 0.5 }}>
            {repostError && <Alert severity="error" onClose={() => setRepostError(null)}>{repostError}</Alert>}
            <Typography variant="body2">
              <T>Use this only when a posted purchase invoice is missing its batch/stock movements. It will create the missing receiving movements for this invoice.</T>
            </Typography>
            <Typography variant="body2" color="text.secondary">
              <T>If stock movements already exist, reposting is blocked to prevent duplicate stock.</T>
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setRepostTarget(null)}><T>Cancel</T></Button>
          <Button color="info" variant="contained" startIcon={<ReplayOutlinedIcon />} onClick={confirmRepostStock}>
            <T>Repost stock</T>
          </Button>
        </DialogActions>
      </Dialog>

      <PurchaseInvoiceDocument
        open={printing !== null}
        invoice={printing}
        party={printingParty}
        costCenterLabel={printingCenter ? `${printingCenter.code} · ${printingCenter.nameEn}` : undefined}
        onClose={() => setPrinting(null)}
      />

      <PurchaseBarcodeLabelsDialog
        open={labeling !== null}
        invoice={labeling}
        items={items}
        onClose={() => setLabeling(null)}
      />
    </Box>
  );
}

// Invoices posted before bonus-diluted costing existed carry only the per-paid-unit cost, so fall
// back to it rather than rendering undefined for history rows.
function lineUnitCost(l: PurchaseLine): number {
  return l.dilutedUnitCostPrice ?? l.unitCostPrice;
}

// One discount tier on a line, exactly as it was entered: the rate first, the SAR amount under it.
// A tier the vendor did not use shows a dash so every line keeps the same three columns.
function LineDiscount({ percent, amount }: { percent: number; amount: number }) {
  if (!(percent > 0)) {
    return (
      <Typography variant="caption" color="text.secondary">
        —
      </Typography>
    );
  }
  return (
    <>
      <Typography variant="caption" sx={{ display: 'block' }}>
        {formatDiscountPercent(percent)}
      </Typography>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
        {formatMoney(amount)}
      </Typography>
    </>
  );
}

function Row({ label, value, bold }: { label: string; value: string; bold?: boolean }) {
  return (
    <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
      <Typography variant={bold ? 'body2' : 'caption'} color={bold ? 'text.primary' : 'text.secondary'} sx={bold ? { fontWeight: 700 } : undefined}>
        {label}
      </Typography>
      <Typography variant={bold ? 'body2' : 'caption'} sx={bold ? { fontWeight: 700 } : undefined}>
        {value}
      </Typography>
    </Stack>
  );
}
