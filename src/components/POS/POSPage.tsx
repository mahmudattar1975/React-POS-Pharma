import { lazy, Suspense, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Box, TextField, Table, TableHead, TableRow, TableCell, TableBody, IconButton, Typography,
  Button, Snackbar, Alert, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Stack, Paper,
  CircularProgress, InputAdornment, List, ListItemButton, ListItemText, Tooltip, MenuItem, Select,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import DiscountOutlinedIcon from '@mui/icons-material/DiscountOutlined';
import MedicationOutlinedIcon from '@mui/icons-material/MedicationOutlined';
import LocalPharmacyOutlinedIcon from '@mui/icons-material/LocalPharmacyOutlined';
import type { Item, Batch, PackLevel } from '../../types/catalog';
import { useCartStore, type ScanResult } from '../../store/cartStore';
import { useHeldCartStore } from '../../store/heldCartStore';
import { useCatalogStore } from '../../store/catalogStore';
import { useDrugInteractionStore } from '../../store/drugInteractionStore';
import { detectDrugInteractions } from '../../utils/drugInteractions';
import { useSalesStore } from '../../store/salesStore';
import { useSettingsStore } from '../../store/settingsStore';
import { useCustomerStore } from '../../store/customerStore';
import { useAuthStore } from '../../store/authStore';
import { useIncentiveStore } from '../../store/incentiveStore';
import { computeLineIncentive } from '../../utils/incentive';
import * as incentiveApi from '../../api/incentiveApi';
import { getBranchContext } from '../../api/branchApi';
import { allocateDocumentRange } from '../../api/documentApi';
import { useCostCenterStore } from '../../store/costCenterStore';
import { resolveCenterForCategory } from '../../utils/costCenters';
import { generateInvoiceQr } from '../../utils/zatcaQr';
import {
  buildSubmitRequest,
  classifyZatcaCheckoutFailure,
  statusFromSubmission,
  zatcaPatchFromSubmission,
} from '../../utils/zatcaInvoice';
import * as zatcaApi from '../../api/zatcaApi';
import { isExpired, isNearExpiry } from '../../utils/fefo';
import { itemCodes, onHandQtyByItem } from '../../utils/itemMaster';
import { useBranchBatches } from '../../store/branchSelectors';
import { activeOfferFor } from '../../utils/pricing';
import { formatPackBreakdown, formatUnitPrice, PACK_LEVEL_LABEL_PLURAL, SELLABLE_PACK_LEVELS, tabletsPerUnit } from '../../utils/packUnits';
import { pointsEarnedFor, sarToPoints } from '../../utils/loyalty';
import { round2 } from '../../utils/vat';
import { currentBranchId } from '../../utils/branchScope';
import { customerDisplayLines, customerDisplayThankYouFrame } from '../../utils/customerDisplay';
import { useCustomerDisplayStore } from '../../store/customerDisplayStore';
import { useScientificMaterialStore } from '../../store/scientificMaterialStore';
import { checkPrice, type PriceCheckResult } from '../../utils/priceCheck';
import { matchesAllTerms } from '../../utils/searchTerms';
import { gs1LookupCodes } from '../../utils/gs1';
import { matchesScannerTerminator, normalizeScannerValue, scannerTerminatorKey } from '../../utils/scannerConfig';
import { formatMoney, formatQty } from '../../utils/format';
import type { SaleHeader, SaleLine, Payment, ZatcaSubmissionStatus, PrescriptionInfo } from '../../types/sales';
import type { WasfatyDispenseLineInput } from '../../types/wasfaty';
import { hasDosages } from '../../utils/dosages';
import { buildPrescriptionLabels, type PrescriptionLabel } from '../../utils/prescriptionLabel';
import { maskNationalId, unmappedWasfatyLines } from '../../utils/wasfaty';
import * as posApi from '../../api/posApi';
import * as hardwareApi from '../../api/hardwareApi';
import { useHardwareStore } from '../../store/hardwareStore';
import { chargeCardTenders, shouldOpenDrawer } from '../../utils/hardwareCheckout';
import * as wasfatyApi from '../../api/wasfatyApi';
import { usePendingSyncStore } from '../../store/pendingSyncStore';
import { usePrescriptionStore } from '../../store/prescriptionStore';
import { useControlledRegisterStore } from '../../store/controlledRegisterStore';
import { POS_PAYMENT_METHOD } from '../../types/pos';
import BatchPickerDialog from './BatchPickerDialog';
import ItemPickerDialog from './ItemPickerDialog';
import PaymentDialog from './PaymentDialog';
import ReceiptView from './ReceiptView';
import DosagePickerDialog from './DosagePickerDialog';
import DosagePrintView from './DosagePrintView';
import DirectionsCheckoutDialog, { type DosagePatch } from './DirectionsCheckoutDialog';
import LineDiscountPopover from './LineDiscountPopover';
import CustomerLookupDialog from './CustomerLookupDialog';
import OtherBranchStockDialog from './OtherBranchStockDialog';
import PrescriptionCaptureDialog, { type PrescriptionCaptureResult } from './PrescriptionCaptureDialog';
import PrescriptionLabelDialog from '../Prescriptions/PrescriptionLabelDialog';
import WasfatyCaptureDialog from './WasfatyCaptureDialog';
const KeyboardShortcutsDialog = lazy(() => import('./KeyboardShortcutsDialog'));
const PriceCheckDialog = lazy(() => import('./PriceCheckDialog'));

import { T, useT } from '../../i18n';
export default function POSPage() {
  const tr = useT();
  const navigate = useNavigate();
  // Load active incentive rules once so badges/totals/records reflect the current list.
  useEffect(() => {
    useIncentiveStore.getState().refresh();
    useIncentiveStore.getState().refreshActive();
  }, []);
  const {
    lines, customer, wasfatySession, startWasfaty, endWasfaty, setCustomer, scan, chooseItem, pickItem,
    addLineForBatch, setLinePackLevel, setLineDosage, updateQty, setLineDiscount, removeLine,
    restoreCart, totals, clear,
  } = useCartStore();

  const allHeldCarts = useHeldCartStore((s) => s.heldCarts);
  const holdCartSnapshot = useHeldCartStore((s) => s.holdCart);
  const recallCartSnapshot = useHeldCartStore((s) => s.recallCart);
  const removeHeldCartSnapshot = useHeldCartStore((s) => s.removeHeldCart);
  const cashierId = useAuthStore((s) => s.session?.cashierId) ?? 'anonymous';
  const heldCartBranchId = currentBranchId();
  const heldCarts = useMemo(
    () => allHeldCarts.filter((h) => h.kind !== 'pickup' && h.branchId === heldCartBranchId && String(h.cashierId) === String(cashierId)),
    [allHeldCarts, heldCartBranchId, cashierId],
  );
  // Click & Collect orders: branch-wide (any cashier may recall by reference).
  const pickupOrders = useMemo(
    () => allHeldCarts.filter((h) => h.kind === 'pickup' && h.branchId === heldCartBranchId),
    [allHeldCarts, heldCartBranchId],
  );
  const [reserveOpen, setReserveOpen] = useState(false);
  const [pickupChannel, setPickupChannel] = useState('phone');
  const [pickupNotes, setPickupNotes] = useState('');

  const { items, offers, decrementBatch, itemById } = useCatalogStore();
  const { nextInvoiceNo, recordSale, updateInvoiceDosages, patchInvoiceWasfaty, reservedInvoiceRange, reserveInvoiceRange } = useSalesStore();
  const settings = useSettingsStore((s) => s.settings);
  const { earnPoints, redeemPoints, pointsBalanceFor } = useCustomerStore();
  const customerPointsBalance = pointsBalanceFor(customer.id);
  // Phase B.1: the category -> center map decides each LINE's department. Both slices are read
  // directly (never rebuilt in the selector) - Zustand v5 returns a fresh array from the selector
  // on every store read, which is the infinite-render trap this codebase has hit before.
  const categoryMap = useCostCenterStore((s) => s.categoryMap);
  const costCenters = useCostCenterStore((s) => s.centers);

  const interactionRules = useDrugInteractionStore((s) => s.rules);
  const ensureInteractionSeeded = useDrugInteractionStore((s) => s.ensureSeeded);
  useEffect(() => { ensureInteractionSeeded(); }, [ensureInteractionSeeded]);
  const cartInteractions = useMemo(
    () => detectDrugInteractions({ cartLines: lines, itemById, rules: interactionRules }),
    [lines, itemById, interactionRules],
  );

  const [scanValue, setScanValue] = useState('');
  const [selectedLineId, setSelectedLineId] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [priceCheckMode, setPriceCheckMode] = useState(false);
  const [priceCheckResult, setPriceCheckResult] = useState<PriceCheckResult | null>(null);
  const [isScanning] = useState(false);
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  // Customer displays (pole + full-screen): paid thank-you hold-until timestamp, a frame
  // sequence guarding the pole's delayed welcome resend, and the last invoice already shown
  // thank-you for (duplicate success events must never re-trigger the display).
  const paidDisplayUntilRef = useRef(0);
  const displaySeqRef = useRef(0);
  const thankYouShownForInvoiceRef = useRef<string | null>(null);

  // Same substring match as the Inventory & Expiry page's search (name AR/EN or ANY barcode) - lets
  // the cashier find an item by typing its name or one of its printed codes, not just the main
  // barcode, without turning the scan field into a full lookup UI. Capped short since it's a
  // dropdown under a single input.
  // Scientific-material search at the till: catalogue sync carries each item's links
  // (denormalized names/code), with the offline master copy as name fallback. Lets the
  // cashier find e.g. Augmentin by typing its Amoxicillin ingredient.
  const knownMaterials = useScientificMaterialStore((s) => s.materials);
  const knownMaterialById = useMemo(
    () => new Map(knownMaterials.map((m) => [m.materialId, m])),
    [knownMaterials],
  );
  const materialCaption = (itemId: string): string | undefined => {
    const item = items.find((i) => i.id === itemId);
    if (!item?.scientificMaterials?.length) return undefined;
    const parts = item.scientificMaterials.map((link) => {
      const known = knownMaterialById.get(link.materialId);
      const name = link.nameEn ?? known?.nameEn ?? link.materialCode ?? `#${link.materialId}`;
      const strength = link.strengthValue != null ? ` ${link.strengthValue}${link.strengthUnit ?? ''}` : '';
      return `${name}${strength}`;
    });
    return parts.join(' · ');
  };
  // One precomputed search string per item (names, codes, item code/no, material names):
  // per-keystroke filtering is then a single includes() per item instead of rebuilding
  // code arrays and resolving material names for all 30k+ items on every key.
  const searchHaystackById = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of items) {
      const materialText = (i.scientificMaterials ?? []).map((link) => {
        const known = knownMaterialById.get(link.materialId);
        return `${link.nameEn ?? known?.nameEn ?? ''} ${link.nameAr ?? known?.nameAr ?? ''} ${link.materialCode ?? known?.materialCode ?? ''}`;
      }).join(' ');
      const codes: string[] = [];
      if (i.barcode) codes.push(i.barcode.toLowerCase());
      if (i.gtin) codes.push(i.gtin.toLowerCase());
      if (i.barcodes) for (const c of i.barcodes) { if (c) codes.push(c.toLowerCase()); }
      m.set(i.id, [
        i.nameEn.toLowerCase(), i.nameAr,
        ...codes,
        (i.itemCode ?? '').toLowerCase(),
        i.itemNo !== undefined ? String(i.itemNo) : '',
        materialText.toLowerCase(),
      ].join(' '));
    }
    return m;
  }, [items, knownMaterialById]);
  // Multi-term "AND" search (utils/searchTerms): "aval sham" matches an item whose
  // precomputed haystack (names, codes, item code/no, materials) contains BOTH terms.
  // Plain Enter without a highlighted suggestion still goes through exact scan (handleScanSubmit).
  const suggestions = useMemo(() => {
    const q = scanValue.trim();
    if (q.length < 2) return [];
    // Barcode/GS1 scanner input is long and machine-paced: skip expensive 100k-item filtering.
    // The Enter/scan submit path resolves the code directly.
    const looksLikeBarcode = /^\d{8,}$/.test(q) || q.length >= 24;
    const gs1Codes = looksLikeBarcode ? null : gs1LookupCodes(scanValue);
    if (looksLikeBarcode) return [];
    return items
      .filter((i) => {
        const haystack = searchHaystackById.get(i.id) ?? '';
        return matchesAllTerms(haystack, scanValue) || (gs1Codes?.some((code) => haystack.includes(code)) ?? false);
      })
      .slice(0, 8);
  }, [items, scanValue, searchHaystackById]);
  // On-hand quantity per item for the suggestion rows, summed once per batch change over THIS
  // branch's batches (the same boundary the till sells from) - never re-filtered per keystroke.
  const branchBatches = useBranchBatches();
  const onHandByItemId = useMemo(() => onHandQtyByItem(branchBatches), [branchBatches]);
  // "(10)" after the item's data in the dropdown - number only, no "Qty" label (owner: the
  // bracket alone reads cleaner at the till). A packed item's shelf is counted in tablets, so
  // it reads as its pack breakdown ("1 box + 4 tablets") instead of a raw count.
  const stockCaption = (item: Item): string => {
    const qty = onHandByItemId.get(item.id) ?? 0;
    return `(${item.pack ? formatPackBreakdown(item.pack, qty) : formatQty(qty)})`;
  };
  const dropdownOpen = isSearchFocused && suggestions.length > 0;

  const [picker, setPicker] = useState<{ open: boolean; item: Item | null; batches: Batch[]; expiredBatches: Batch[]; scannedBatchId?: string }>({
    open: false,
    item: null,
    batches: [],
    expiredBatches: [],
  });
  // A shared cosmetic barcode resolves to several items; the cashier chooses the pack in hand.
  const [itemPicker, setItemPicker] = useState<{ open: boolean; items: Item[]; scan: string }>({
    open: false,
    items: [],
    scan: '',
  });
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [customerDialogOpen, setCustomerDialogOpen] = useState(false);
  const [wasfatyDialogOpen, setWasfatyDialogOpen] = useState(false);
  const [prescriptionDialogOpen, setPrescriptionDialogOpen] = useState(false);
  const [prescription, setPrescription] = useState<PrescriptionInfo | null>(null);
  // The registry side of the same capture: which prescription this sale dispenses against and the
  // exact quantity per line, already validated by planDispense in the dialog.
  const [prescriptionDispense, setPrescriptionDispense] = useState<PrescriptionCaptureResult | null>(null);
  const recordPrescriptionDispense = usePrescriptionStore((s) => s.recordDispense);
  const recordControlledMovement = useControlledRegisterStore((s) => s.recordMovement);
  // Labels for the sale that just finished, built from the registry once the dispense is recorded.
  // Kept in POS state (not the receipt) because the label dialog and the receipt must never be
  // mounted together - each owns a different @page rule.
  const [prescriptionLabels, setPrescriptionLabels] = useState<PrescriptionLabel[]>([]);
  const [isSubmittingSale, setIsSubmittingSale] = useState(false);
  const [receipt, setReceipt] = useState<SaleHeader | null>(null);
  // Post-payment directions step (sale paid, receipt not yet shown). Kept separate from `receipt`
  // so the two dialogs never overlap.
  const [directionsSale, setDirectionsSale] = useState<SaleHeader | null>(null);
  // Kept separate from `receipt` on purpose: the two print surfaces must never be mounted at the
  // same time, so choosing the direction sheet closes the receipt dialog first.
  const [dosageInvoice, setDosageInvoice] = useState<SaleHeader | null>(null);
  // True only for the after-invoice chain: the sheet then prints itself once, no extra click.
  const [dosageAutoPrint, setDosageAutoPrint] = useState(false);
  const [dosageLineId, setDosageLineId] = useState<string | null>(null);
  const [branchStockItem, setBranchStockItem] = useState<Item | null>(null);
  const [toast, setToast] = useState<{
    message: string;
    severity: 'warning' | 'success';
    action?: { label: string; onClick: () => void };
  } | null>(null);
  // MUI's Snackbar only restarts its autoHideDuration timer when `open` itself flips false->true -
  // if a second notice arrives while the first is still showing, `open` never changes and the
  // FIRST notice's stale timer silently closes the second one early. Keying the Snackbar forces a
  // fresh instance (and timer) per notice, even back-to-back ones for the same item/offer.
  const toastSeq = useRef(0);
  const [toastKey, setToastKey] = useState(0);
  const [discountEditor, setDiscountEditor] = useState<{ anchorEl: HTMLElement; lineId: string } | null>(null);

  const t = totals();
  // Option A split: covered lines are invoiced at the NUPCO-approved value and settled by the
  // `wasfaty` tender, so only the remainder is collected from the patient. The invoice total itself
  // stays the full NUPCO value - that is what NUPCO reimburses against.
  const coveredLines = useMemo(() => lines.filter((l) => l.wasfaty), [lines]);
  const coveredTotal = useMemo(
    () => round2(coveredLines.reduce((sum, line) => sum + line.totalInclVat, 0)),
    [coveredLines],
  );
  const patientDue = round2(t.totalInclVat - coveredTotal);
  // Customer displays: the 2-line pole display (ASCII frames) and the full-screen second
  // monitor (/customer-display, driven by useCustomerDisplayStore) mirror the same states:
  // welcome (empty cart) / last item + its price (building) / total due (payment open).
  // After a settled sale the paid thank-you frame is held (paidDisplayUntilRef) so the
  // cleared cart does not instantly overwrite it; the full-screen page returns to welcome
  // itself after 10s. Best effort throughout - a display fault must never block the sale.
  useEffect(() => {
    const hardware = useHardwareStore.getState().hardware;
    const names = { storeNameEn: settings.storeNameEn, storeNameAr: settings.storeNameAr };
    const webDisplay = useCustomerDisplayStore.getState();
    const lastLine = lines.find((l) => l.id === selectedLineId) ?? lines[lines.length - 1];
    if (paymentOpen) {
      webDisplay.showPayment({
        invoiceTotal: t.totalInclVat, patientDue, wasfatyCovered: coveredTotal, linesCount: lines.length,
      });
    } else if (lines.length === 0) {
      if (Date.now() < paidDisplayUntilRef.current) return;
      webDisplay.showWelcome(names.storeNameEn, names.storeNameAr);
    } else if (lastLine) {
      webDisplay.showItem({
        ...names,
        itemNameEn: lastLine.itemNameEn, itemNameAr: lastLine.itemNameAr,
        qty: lastLine.qty, unitPrice: lastLine.unitPrice, lineTotal: lastLine.totalInclVat,
        linesCount: lines.length, invoiceTotal: t.totalInclVat,
      });
    }
    if (hardware.customerDisplayConnection === 'disabled') return;
    if (Date.now() < paidDisplayUntilRef.current) return;
    const [line1, line2] = customerDisplayLines({
      paymentOpen,
      linesCount: lines.length,
      totalInclVat: t.totalInclVat,
      patientDue,
      idleLine1: settings.storeNameEn,
      lastItemName: lastLine?.itemNameEn,
      lastItemAmount: lastLine?.totalInclVat,
      columns: hardware.customerDisplayColumns,
    });
    displaySeqRef.current += 1;
    hardwareApi.showCustomerDisplay(line1, line2).catch(() => undefined);
  }, [paymentOpen, patientDue, lines, selectedLineId, coveredTotal, t.totalInclVat, settings.storeNameEn, settings.storeNameAr]);
  const unmappedWasfaty = useMemo(
    () => unmappedWasfatyLines(lines),
    [lines],
  );
  // Derived from the line id (not a copied line object) so the picker always shows the live line.
  const dosageLine = dosageLineId ? lines.find((l) => l.id === dosageLineId) : undefined;
  const dosageItem = dosageLine ? itemById(dosageLine.itemId) ?? null : null;

  // Recomputed from the live cart every render (not cached in state) - if the cashier removes the
  // one controlled item after a prescription was already captured, the gate below re-evaluates
  // against an empty list rather than trusting stale state.
  const controlledLines = useMemo(
    () =>
      lines
        .map((l) => {
          const status = itemById(l.itemId)?.controlledStatus;
          return status
            ? {
                itemId: l.itemId,
                itemNameEn: l.itemNameEn,
                itemNameAr: l.itemNameAr,
                unit: l.unit,
                qty: l.qty,
                controlledStatus: status,
                dosage: l.dosage,
              }
            : null;
        })
        .filter((l): l is NonNullable<typeof l> => l !== null),
    [lines, itemById]
  );

  function notify(message: string, severity: 'warning' | 'success', action?: { label: string; onClick: () => void }) {
    toastSeq.current += 1;
    setToastKey(toastSeq.current);
    setToast({ message, severity, action });
  }

  // A batch can pass its expiry date while it sits in the basket (a till left open overnight).
  // Blocking at checkout too means no invoice can ever be issued for expired stock, even when the
  // PaymentDialog was opened before the date rolled over.
  function refuseExpiredLines(): boolean {
    const expired = lines
      .filter((l) => isExpired(l.expiryDate))
      .map((l) => `${l.itemNameEn} (${l.batchNo})`);
    if (expired.length === 0) return false;
    notify(`Remove expired batches before checkout: ${expired.join(', ')}.`, 'warning');
    return true;
  }

  // Flags a promo the moment its item is added, not just via the cart row's chip - the cashier
  // is looking at the scan field right then, not necessarily the cart table, and this is the
  // natural moment to mention the deal to the customer before ringing up the rest of the order.
  function noteOfferIfAny(item: Item) {
    const today = new Date().toISOString().slice(0, 10);
    const offer = activeOfferFor(item, offers, today, settings.branchId?.trim() || undefined);
    if (offer) notify(`Offer on ${item.nameEn}: ${offer.label} — let the customer know.`, 'success');
  }

  function applyScanResult(result: ScanResult) {
    if (result.type === 'not-found') notify('Item not found for that barcode.', 'warning');
    else if (result.type === 'out-of-stock') {
      // Stock at the other pharmacies is read from the shared app database, so local catalogue items
      // can be checked too - not just ERP-sourced ones.
      notify(
        `${result.item.nameEn} has no stock in any batch.`,
        'warning',
        { label: 'Check other branches', onClick: () => setBranchStockItem(result.item) }
      );
    } else if (result.type === 'all-batches-expired') {
      // The item is stocked, but every batch here is past its date. That is a different instruction
      // to the cashier than "out of stock", and other branches may still hold a sellable lot.
      notify(
        `${result.item.nameEn} has no sellable batches: all stock here is expired.`,
        'warning',
        { label: 'Check other branches', onClick: () => setBranchStockItem(result.item) }
      );
    } else if (result.type === 'expired-batch') {
      notify(`Batch ${result.batchNo} of ${result.itemNameEn} has expired and cannot be sold.`, 'warning');
    } else if (result.type === 'no-batch-matched') {
      const detail = result.scannedBatchNo
        ? ` (scanned: ${result.scannedBatchNo}${result.availableBatchNos?.length ? `, on hand: ${result.availableBatchNos.join(', ')}` : ''})`
        : '';
      notify(`Scanned batch/expiry doesn't match stock on hand for ${result.itemNameEn}.${detail}`, 'warning');
    }
    else if (result.type === 'choose-batch') setPicker({
      open: true,
      item: result.item,
      batches: result.batches,
      expiredBatches: result.expiredBatches ?? [],
      scannedBatchId: result.scannedBatchId,
    });
    else if (result.type === 'choose-item') setItemPicker({
      open: true,
      items: result.items,
      scan: result.scan,
    });
    else if (result.type === 'duplicate-serial') {
      notify(
        `Serial ${result.serialNo} is already in the basket for ${result.itemNameEn}. One pack can only be sold once.`,
        'warning',
      );
    } else if (result.type === 'added') {
      noteOfferIfAny(result.item);
      // Unpriced catalogue rows (basePrice 0 and no batch override) would otherwise sell
      // silently at SAR 0.00 - warn the cashier to price the item in Item Master first.
      const addedLine = useCartStore.getState().lines.find((l) => l.itemId === result.item.id);
      if (addedLine && addedLine.unitPrice === 0) {
        notify(`${result.item.nameEn} has no selling price set. Set a price in Item Master before selling.`, 'warning');
      }
      // Drug interaction check (warning only - never blocks sale). Checks the full cart so the
      // just-added item is evaluated against everything already on the basket.
      const hits = detectDrugInteractions({
        cartLines: useCartStore.getState().lines,
        itemById,
        rules: useDrugInteractionStore.getState().rules,
      }).filter((h) => h.itemAId === result.item.id || h.itemBId === result.item.id);
      if (hits.length > 0) {
        const top = hits[0];
        const names = [...new Set(hits.map((h) => `${h.itemAName} + ${h.itemBName}`))].join('; ');
        notify(`⚠ Drug interaction (${top.severity}): ${names}. ${top.effectEn}`, 'warning');
      }
    }
  }

  // Global cashier shortcuts. Registered every render with fresh cart/dialog state; scan field
  // stops propagation for scanner terminator keys. No checkout rule is bypassed by F4.
  useEffect(() => {
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.defaultPrevented || e.isComposing) return;

      const key = e.key;
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      const dialogOpen =
        paymentOpen ||
        receipt !== null ||
        prescriptionDialogOpen ||
        wasfatyDialogOpen ||
        customerDialogOpen ||
        picker.open ||
        itemPicker.open ||
        discountEditor !== null ||
        shortcutsOpen ||
        priceCheckResult !== null ||
        branchStockItem !== null ||
        prescriptionLabels.length > 0 ||
        dosageLineId !== null ||
        dosageInvoice !== null ||
        directionsSale !== null;

      if (key === 'F1') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }
      if (key === 'F2' && !dialogOpen) {
        e.preventDefault();
        setCustomerDialogOpen(true);
        return;
      }
      if (key === 'F3') {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (key === 'F4' && !dialogOpen && lines.length > 0) {
        e.preventDefault();
        startCheckout();
        return;
      }
      if (key === 'F5' && !dialogOpen) {
        e.preventDefault();
        holdCurrentCart();
        return;
      }
      if (key === 'F6' && !dialogOpen && lines.length > 0) {
        e.preventDefault();
        openDiscount();
        return;
      }
      if (key === 'F8') {
        e.preventDefault();
        if (paymentOpen) setPaymentOpen(false);
        else if (priceCheckResult) setPriceCheckResult(null);
        else if (discountEditor) setDiscountEditor(null);
        else if (shortcutsOpen) setShortcutsOpen(false);
        else cancelCurrentSale();
        return;
      }
      // F12 + Ctrl+R are implemented in ReceiptView, which owns print-page measurement.
      if (key === 'Escape') {
        e.preventDefault();
        setShortcutsOpen(false);
        setPriceCheckResult(null);
        setDiscountEditor(null);
        setPaymentOpen(false);
        setPrescriptionDialogOpen(false);
        setWasfatyDialogOpen(false);
        setCustomerDialogOpen(false);
        setPrescriptionLabels([]);
        setBranchStockItem(null);
        setDosageLineId(null);
        setPicker({ open: false, item: null, batches: [], expiredBatches: [] });
        setItemPicker({ open: false, items: [], scan: '' });
        setScanValue('');
        setIsSearchFocused(false);
        // Esc clears scan/closes overlays; it does not cancel or clear the sale.
        return;
      }

      const incKey =
        (ctrlOrMeta && (key === 'ArrowUp' || key === '=' || key === '+')) ||
        e.code === 'NumpadAdd';
      const decKey =
        (ctrlOrMeta && (key === 'ArrowDown' || key === '-')) ||
        e.code === 'NumpadSubtract';
      if (!dialogOpen && incKey) {
        e.preventDefault();
        adjustQuantity(1);
        return;
      }
      if (!dialogOpen && decKey) {
        e.preventDefault();
        adjustQuantity(-1);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  function handleScanSubmit() {
    const raw = scanValue;
    const value = normalizeScannerValue(raw);
    if (!value) return;
    if (value !== raw && /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/.test(raw)) {
      notify(tr('Keyboard was Arabic during scan — converted automatically. Set scanner/keyboard to English.'), 'warning');
    }
    setScanValue('');
    if (priceCheckMode) {
      runPriceCheck(value); // Price check never calls `scan`, `applyScanResult`, or any add-line path.
    } else {
      applyScanResult(scan(value));
    }
    inputRef.current?.focus();
  }

  function runPriceCheck(rawScan: string, selectedItemId?: string) {
    const query = rawScan.trim();
    if (!query) return;

    const catalog = useCatalogStore.getState();
    // Read-only: no `scan`, `pickItem`, `chooseItem`, `addLineForBatch`, `upsertErpItem`, payment,
    // prescription, stock, customer, Wasfaty or invoice mutation. Rechecks stock at checkout separately.
    const result = checkPrice(
      query,
      {
        findItemsByBarcode: catalog.findItemsByBarcode,
        batchesForItem: catalog.batchesForItem,
        offers,
        customerTier: customer.tier,
        branchId: currentBranchId(),
        wasfatySession: !!wasfatySession,
      },
      selectedItemId,
    );
    setPriceCheckResult(result);
    inputRef.current?.focus();
  }

  function pickFromSuggestions(item: Item) {
    if (isScanning) return;
    setScanValue('');
    setHighlightedIndex(-1);
    if (priceCheckMode) {
      runPriceCheck(item.barcode);
      return;
    }
    applyScanResult(pickItem(item));
    inputRef.current?.focus();
  }

  // The cashier resolved a shared cosmetic barcode. Reuse the original scan text so a GS1 payload
  // still targets its named batch instead of falling back to FEFO.
  function pickScannedItem(item: Item) {
    const { scan: rawScan } = itemPicker;
    setItemPicker({ open: false, items: [], scan: '' });
    applyScanResult(chooseItem(item, rawScan));
    inputRef.current?.focus();
  }

  function startCheckout() {
    if (lines.length === 0) return;
    if (settings.branchIsActive === false || settings.branchConfigured === false) {
      notify(
        settings.branchIsActive === false
          ? 'This branch is deactivated. Contact an administrator before selling.'
          : 'This terminal has no configured branch (server branch.json). Contact an administrator.',
        'warning',
      );
      return;
    }
    if (refuseExpiredLines()) return;
    // A covered line with no NUPCO code must never be quietly charged to the patient:
    // the cashier is sent to the mapping screen instead of being allowed to checkout.
    if (unmappedWasfaty.length > 0) {
      notify(
        `Map these items before dispensing: ${unmappedWasfaty.join(', ')}.`,
        'warning',
        { label: 'Map items', onClick: () => navigate('/wasfaty-mapping') },
      );
      return;
    }
    if (controlledLines.length > 0 && !prescription) setPrescriptionDialogOpen(true);
    else setPaymentOpen(true);
  }

  function openDiscount() {
    if (lines.length === 0) {
      notify('Nothing to discount.', 'warning');
      return;
    }
    const line = lines.find((l) => l.id === selectedLineId) ?? lines[0];
    if (line.offerLabel) {
      notify('Manual discount is unavailable while this item has an active offer.', 'warning');
      return;
    }
    if (line.wasfaty) {
      notify('Wasfaty-covered lines cannot take a manual discount.', 'warning');
      return;
    }
    setSelectedLineId(line.id);
    setDiscountEditor({ anchorEl: inputRef.current ?? document.body, lineId: line.id });
  }

  function adjustQuantity(delta: 1 | -1) {
    const line = lines.find((l) => l.id === selectedLineId) ?? lines[0];
    if (!line) return;
    setSelectedLineId(line.id);

    if (line.serials?.length) {
      notify('Serialized lines cannot adjust quantity without scanning/removing packs.', 'warning');
      return;
    }
    if (delta === -1 && line.qty <= 1) removeLine(line.id);
    else updateQty(line.id, line.qty + delta);
  }

  function cancelCurrentSale() {
    const hasSale = lines.length > 0 || !!prescription || !!prescriptionDispense || !!wasfatySession;
    if (!hasSale) return;
    if (!window.confirm(tr('Cancel current unsaved sale?'))) return;

    clear();
    setPrescription(null);
    setPrescriptionDispense(null);
    setPrescriptionDialogOpen(false);
    setPaymentOpen(false);
    setDiscountEditor(null);
    setScanValue('');
    setSelectedLineId(null);
    inputRef.current?.focus();
  }

  function holdCurrentCart() {
    if (lines.length === 0) {
      notify('Nothing to hold.', 'warning');
      return;
    }
    if (isSubmittingSale) return;

    holdCartSnapshot({
      lines: structuredClone(lines),
      customer: structuredClone(customer),
      wasfatySession: wasfatySession ? structuredClone(wasfatySession) : null,
      prescription: prescription ? structuredClone(prescription) : null,
      prescriptionDispense: prescriptionDispense ? structuredClone(prescriptionDispense) : null,
      branchId: heldCartBranchId,
      cashierId,
    });

    clear();
    setPrescription(null);
    setPrescriptionDispense(null);
    setPrescriptionDialogOpen(false);
    setPaymentOpen(false);
    setScanValue('');
    setSelectedLineId(null);
    setHighlightedIndex(-1);
    inputRef.current?.focus();
    notify('Sale held. Stock and payments were not changed.', 'success');
  }

  function reserveForPickup() {
    if (lines.length === 0) {
      notify('Nothing to reserve.', 'warning');
      return;
    }
    if (isSubmittingSale) return;
    const snapshot = holdCartSnapshot({
      lines: structuredClone(lines),
      customer: structuredClone(customer),
      wasfatySession: wasfatySession ? structuredClone(wasfatySession) : null,
      prescription: prescription ? structuredClone(prescription) : null,
      prescriptionDispense: prescriptionDispense ? structuredClone(prescriptionDispense) : null,
      branchId: heldCartBranchId,
      cashierId,
      kind: 'pickup',
      label: customer.id && customer.id !== 'cus-walkin' ? customer.nameEn || customer.nameAr : undefined,
      pickupChannel,
      pickupNotes: pickupNotes.trim() || undefined,
    });
    clear();
    setPrescription(null);
    setPrescriptionDispense(null);
    setPaymentOpen(false);
    setScanValue('');
    setSelectedLineId(null);
    setHighlightedIndex(-1);
    setReserveOpen(false);
    setPickupNotes('');
    inputRef.current?.focus();
    if (snapshot?.pickupReference) {
      notify(`Reserved for pickup — reference ${snapshot.pickupReference}`, 'success');
    } else {
      notify('Reserved for pickup.', 'success');
    }
  }

  function recallHeldCart(id: string) {
    if (lines.length > 0) {
      notify('Hold or clear the current sale before recalling another.', 'warning');
      return;
    }

    const snapshot = recallCartSnapshot(id);
    if (!snapshot) return;

    restoreCart({
      lines: snapshot.lines,
      customer: snapshot.customer,
      wasfatySession: snapshot.wasfatySession,
    });
    setPrescription(snapshot.prescription);
    setPrescriptionDispense(snapshot.prescriptionDispense);
    setPaymentOpen(false);
    setScanValue('');
    setSelectedLineId(snapshot.lines[0]?.id ?? null);
    inputRef.current?.focus();
    notify('Held sale recalled. Check stock, expiry and prices before checkout.', 'success');
  }

  function handleScanKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (dropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      e.preventDefault();
      setHighlightedIndex((i) => {
        const next = e.key === 'ArrowDown' ? i + 1 : i - 1;
        if (next < 0) return suggestions.length - 1;
        if (next >= suggestions.length) return 0;
        return next;
      });
      return;
    }
    if (matchesScannerTerminator(e, scannerTerminatorKey())) {
      if (dropdownOpen && highlightedIndex >= 0 && suggestions[highlightedIndex]) {
        if (priceCheckMode || scannerTerminatorKey() === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          pickFromSuggestions(suggestions[highlightedIndex]);
          return;
        }
      }
      e.preventDefault();
      e.stopPropagation();
      void handleScanSubmit();
      return;
    }
    if (e.key === 'Escape') setIsSearchFocused(false);
  }

  function pickBatch(batch: Batch) {
    if (picker.item) {
      // The dialog renders expired rows disabled, but keep this guard here as well: a batch can
      // expire while the picker is open, and the store must never be asked to add it.
      if (isExpired(batch.expiryDate)) {
        notify(`Batch ${batch.batchNo} has expired and cannot be sold.`, 'warning');
        return;
      }
      if (!addLineForBatch(picker.item, batch, 1)) {
        notify(`Batch ${batch.batchNo} is no longer available. Choose another batch.`, 'warning');
        return;
      }
      noteOfferIfAny(picker.item);
      const hits = detectDrugInteractions({
        cartLines: useCartStore.getState().lines,
        itemById,
        rules: useDrugInteractionStore.getState().rules,
      }).filter((h) => h.itemAId === picker.item!.id || h.itemBId === picker.item!.id);
      if (hits.length > 0) {
        const top = hits[0];
        const names = [...new Set(hits.map((h) => `${h.itemAName} + ${h.itemBName}`))].join('; ');
        notify(`⚠ Drug interaction (${top.severity}): ${names}. ${top.effectEn}`, 'warning');
      }
    }
    setPicker({ open: false, item: null, batches: [], expiredBatches: [] });
    inputRef.current?.focus();
  }

  async function completeSale(patientPayments: Payment[], changeDue = 0) {
    if (refuseExpiredLines()) {
      setPaymentOpen(false);
      return;
    }
    setIsSubmittingSale(true);
    // Refresh the terminal branch before issuing the number. config/branch.json may have changed
    // without a hard browser refresh; when the server is down this fails silently and the cached
    // branch from settingsStore is used, so an offline till still sells with a stable prefix.
    await getBranchContext(1500).catch(() => undefined);
    // Phase 2 gate (docs/branch-numbering-design.md D6): a branch the server just told us is
    // deactivated, or a terminal with no configured branch, must not issue documents. Unknown
    // verdicts (server unreachable at boot, flags still undefined) keep selling offline.
    const verdict = useSettingsStore.getState().settings;
    if (verdict.branchIsActive === false || verdict.branchConfigured === false) {
      setIsSubmittingSale(false);
      notify(
        verdict.branchIsActive === false
          ? 'This branch is deactivated. Contact an administrator before selling.'
          : 'This terminal has no configured branch (server branch.json). Contact an administrator before selling.',
        'warning',
      );
      return;
    }
    const invoiceType = customer.vatNumber ? 'standard' : 'simplified';
    // Reserve a fresh block of server numbers when the current one is exhausted (Phase 2): the
    // block then issues offline-safe numbers no other terminal of this branch can repeat. Any
    // failure falls back to the local counters exactly as before Phase 2.
    if (!reservedInvoiceRange(invoiceType)) {
      try {
        const range = await allocateDocumentRange(invoiceType === 'standard' ? 'sale_standard' : 'sale_simplified', 100, 1500);
        reserveInvoiceRange(invoiceType, range.start, range.count);
      } catch {
        // Offline / endpoint unavailable: nextInvoiceNo uses the local counter sequence.
      }
    }
    const invoiceNo = nextInvoiceNo(invoiceType);
    const date = new Date().toISOString();
    const activeSession = wasfatySession;
    // The coverage leg is added here, not typed by the cashier: the invoice is issued at the
    // NUPCO-approved value and settled 100% by Wasfaty on the covered lines. `patientPayments` is
    // exactly what PaymentDialog collected, which is the non-covered remainder.
    const coveredTotal = round2(
      lines.filter((l) => l.wasfaty).reduce((sum, l) => sum + l.totalInclVat, 0),
    );
    const payments: Payment[] =
      coveredTotal > 0
        ? [...patientPayments.filter((p) => p.method !== 'wasfaty'), { method: 'wasfaty', amount: coveredTotal }]
        : patientPayments;

    // Hardware: charge the card legs on the terminal BEFORE the invoice is issued. A decline
    // aborts the checkout with the cart intact; an earlier approved leg is reversed inside the
    // helper. With the terminal disabled this is skipped and the tender is recorded as before.
    const hardware = useHardwareStore.getState().hardware;
    let settledPayments = payments;
    if (hardware.terminalConnection !== 'disabled') {
      const charged = await chargeCardTenders(payments, invoiceNo, hardwareApi.terminalSale, hardwareApi.terminalCancel);
      if (!charged.ok) {
        setIsSubmittingSale(false);
        notify(`Payment terminal: ${charged.message}`, 'warning');
        return;
      }
      settledPayments = charged.payments;
    }

    // Points are phone-linked, like the legacy patient ledger - an anonymous walk-in sale never
    // earns, and only ever redeems if the till happened to have a real customer selected. On a
    // Wasfaty sale, points accrue on the patient's own spend, not on the government-covered part.
    const pointsRedeemedSar = round2(patientPayments.filter((p) => p.method === 'points').reduce((s, p) => s + p.amount, 0));
    const pointsRedeemed = pointsRedeemedSar > 0 ? sarToPoints(pointsRedeemedSar) : 0;
    const pointsEarned = customer.phone ? pointsEarnedFor(patientDue, customer.tier) : 0;

    const saleLines: SaleLine[] = lines.map((l) => ({
      id: l.id,
      itemId: l.itemId,
      itemNameAr: l.itemNameAr,
      itemNameEn: l.itemNameEn,
      batchId: l.batchId,
      batchNo: l.batchNo,
      expiryDate: l.expiryDate,
      qty: l.qty,
      packLevel: l.packLevel,
      baseQty: l.baseQty,
      // Every scanned pack's DataMatrix identity, frozen on the sale. A full return of this invoice
      // later reports these same units for Pharmacy Sale Cancel.
      serials: l.serials?.length ? l.serials : undefined,
      unit: l.unit,
      unitPrice: l.unitPrice,
      vatRate: l.vatRate,
      offerLabel: l.offerLabel,
      manualDiscountType: l.manualDiscountType,
      manualDiscountValue: l.manualDiscountValue,
      discountAmount: l.discountAmount,
      netExclVat: l.netExclVat,
      vatAmount: l.vatAmount,
      totalInclVat: l.totalInclVat,
      returnedQty: 0,
      // Frozen purchase cost from the sold batch (per base unit; total over the base qty actually
      // deducted), so the issued invoice reports its cost from the purchase invoice that stocked
      // this batch — never from today's item-master default.
      unitCostPrice: l.unitCostPrice ?? 0,
      totalCost: Math.round(((l.baseQty ?? l.qty) * (l.unitCostPrice ?? 0) + Number.EPSILON) * 1000) / 1000,
      controlledStatus: itemById(l.itemId)?.controlledStatus,
      // RSD reports drugs only. The item master's "Batch / expiry tracking" switch marks a drug;
      // supplies and non-dated goods keep it off and are skipped by the RSD enqueue.
      requiresBatchTracking: itemById(l.itemId)?.requiresBatchTracking,
      // The directions as chosen for this line - frozen on the sale, so a later library edit or a
      // reprint cannot silently change what this patient was told.
      dosage: l.dosage,
      // Department attribution for this line, resolved from the item's category (costcenter.md
      // §9.1). Unmapped categories fall back to the store's branch center, so the line is never
      // left blank by a stale map; the cashier still answers nothing (§7.4 zero-friction rule).
      costCenterId: resolveCenterForCategory(
        itemById(l.itemId)?.category,
        categoryMap,
        costCenters,
        date,
        settings.costCenterId,
      ).costCenterId,
      // Frozen coverage snapshot (Option A). `nupcoUnitPrice` is the VAT-exclusive price actually
      // invoiced; `claimAmount` is the VAT-inclusive line total NUPCO/supplier reimburses; the
      // patient share on a covered line is exactly 0.00. None of these are ever re-derived later.
      nupcoCode: l.wasfaty ? l.nupcoCode : undefined,
      nupcoUnitPrice: l.wasfaty ? l.unitPrice : undefined,
      patientShare: l.wasfaty ? 0 : undefined,
      claimAmount: l.wasfaty ? l.totalInclVat : undefined,
      wasfatyLineId: l.wasfaty ? l.id : undefined,
      // Incentive / profit bonus snapshot (Phase C). Computed from the active rule for this item on
      // the sale date; undefined when no rule applies. Editing the incentive list later never rewrites
      // an issued invoice.
      incentiveType: (() => {
        const rule = useIncentiveStore.getState().activeRuleFor(itemById(l.itemId)?.barcode ?? l.itemId, date.slice(0, 10));
        return rule?.incentiveType;
      })(),
      incentiveRate: (() => {
        const rule = useIncentiveStore.getState().activeRuleFor(itemById(l.itemId)?.barcode ?? l.itemId, date.slice(0, 10));
        return rule?.rate;
      })(),
      incentiveAmount: (() => {
        const rule = useIncentiveStore.getState().activeRuleFor(itemById(l.itemId)?.barcode ?? l.itemId, date.slice(0, 10));
        return computeLineIncentive({ incentiveItem: rule, qty: l.qty, netExclVat: l.netExclVat, today: date.slice(0, 10) });
      })(),
    }));

    // Try the real ZATCA Phase 2 flow (server-side signing + clearance/reporting submission)
    // first. A POS cannot block a sale on that backend being reachable or onboarded, though - if
    // it fails for any reason, fall back to the Phase 1 client-side QR so the cashier can still
    // complete the sale, and record WHY so the Sales invoices tab can tell an unsubmitted sale apart
    // from one ZATCA actually rejected (see types/sales.ts).
    let zatcaQrBase64: string;
    let zatcaStatus: ZatcaSubmissionStatus;
    let zatcaEvidence: Partial<SaleHeader> = {};
    try {
      // Build from the frozen sale snapshot (not the live cart) with the same helper the Retry
      // button uses. Previously checkout hand-built this object while retry used a helper, so an
      // empty buyer VAT or a missing English name could make the resubmitted document differ from
      // the one originally issued.
      const result = await zatcaApi.submitInvoice(buildSubmitRequest({
        invoiceNo,
        invoiceType,
        date,
        customerNameAr: customer.nameAr,
        customerNameEn: customer.nameEn,
        customerVatNumber: customer.vatNumber || undefined,
        lines: saleLines,
        payments: settledPayments,
      }));
      zatcaQrBase64 = result.qrBase64;
      zatcaStatus = statusFromSubmission(result, invoiceType);
      zatcaEvidence = zatcaPatchFromSubmission(result, invoiceType, new Date().toISOString());
    } catch (err) {
      zatcaQrBase64 = generateInvoiceQr({
        sellerName: settings.storeNameEn,
        vatRegistrationNo: settings.vatRegistrationNo,
        isoTimestamp: date,
        totalInclVat: t.totalInclVat,
        totalVatAmount: t.totalVatAmount,
      });
      // Transport/onboarding failure = the signing server never took the document, so this sale is
      // a genuine Phase 1 fallback. An HTTP answer that says "not now" keeps the invoice pending.
      zatcaStatus = classifyZatcaCheckoutFailure(err) === 'server_unavailable'
        ? 'phase1_fallback'
        : 'pending_submission';
      zatcaEvidence = {
        zatcaFailureReason: err instanceof Error ? err.message : String(err),
      };
    }
    // Keep the Phase 1 QR unless the server returned a stamped one (zatcaEvidence carries it only
    // on success), so a failed attempt never erases the QR the receipt already printed.
    const zatcaQrFinal = zatcaEvidence.zatcaQrBase64 ?? zatcaQrBase64;

    // Best-effort mirror into dotnet-pos for cashier commission/shift tracking - this sale is
    // already final (ZATCA/receipt/loyalty are all settled above), so a failure here (backend
    // down, network) must never undo or block it. It just means this sale earns no commission.
    let posSaleId: number | undefined;
    const posItemIdByLineId = new Map<string, number>();
    try {
      const posResult = await posApi.createSale({
        invoiceNo,
        customerName: customer.nameEn || customer.nameAr,
        // Stable retry key for THIS checkout attempt. A caller retrying this exact request
        // must reuse it with identical payload; dotnet-pos replays the committed sale instead
        // of recording commission/shift value twice.
        idempotencyKey: `checkout-${crypto.randomUUID()}`,
        payments: settledPayments.map((p) => ({
          method: POS_PAYMENT_METHOD[p.method],
          amount: p.amount,
          ...(p.method === 'card' && p.cardNetwork ? { cardNetwork: p.cardNetwork } : {}),
        })),
        items: lines.map((l) => ({
          barcode: itemById(l.itemId)?.barcode ?? l.itemId,
          name: l.itemNameEn,
          qty: l.qty,
          unitPrice: round2(l.netExclVat / l.qty),
          vatRate: l.vatRate,
          lineTotal: l.totalInclVat,
        })),
      });
      posSaleId = posResult.id;
      lines.forEach((l, i) => {
        const posItemId = posResult.items[i]?.id;
        if (posItemId != null) posItemIdByLineId.set(l.id, posItemId);
      });
    } catch (err) {
      console.warn('dotnet-pos sale mirror failed (no commission tracked for this sale):', err);
    }
    saleLines.forEach((l) => {
      l.posItemId = posItemIdByLineId.get(l.id);
    });

    const invoice: SaleHeader = {
      id: crypto.randomUUID(),
      invoiceNo,
      invoiceType,
      date,
      customerId: customer.id,
      customerNameAr: customer.nameAr,
      customerNameEn: customer.nameEn,
      // Buyer VAT number is part of the DOCUMENT on a standard invoice (ZATCA clears against it),
      // not just customer-master metadata - so it is snapshotted onto the sale like everything else
      // that must never change after the fact.
      customerVatNumber: customer.vatNumber || undefined,
      lines: saleLines,
      subtotalExclVat: t.subtotalExclVat,
      totalDiscount: t.totalDiscount,
      totalVatAmount: t.totalVatAmount,
      totalInclVat: t.totalInclVat,
      totalIncentive: round2(saleLines.reduce((s, l) => s + (l.incentiveAmount ?? 0), 0)),
      payments: settledPayments,
      // Phase 2 evidence (UUID, ICV, invoice hash, environment) from the submission attempt above;
      // the QR is the stamped one when ZATCA answered, otherwise the Phase 1 fallback.
      ...zatcaEvidence,
      zatcaQrBase64: zatcaQrFinal,
      zatcaStatus,
      status: 'completed',
      cashierName: settings.cashierName,
      // Branch tagging by default from the "current store" setting - the cashier never answers
      // a cost-center question (zero POS friction, costcenter.md §7.4); clicks land on the
      // branch automatically.
      costCenterId: settings.costCenterId,
      pointsEarned: pointsEarned || undefined,
      pointsRedeemed: pointsRedeemed || undefined,
      prescription: prescription ?? undefined,
      channel: activeSession ? 'wasfaty' : undefined,
      wasfaty: activeSession
        ? {
            ...activeSession,
            provider: 'manual',
            status: 'manual_recorded',
            pharmacistId: activeSession.pharmacistId ?? settings.cashierName,
            dispensedAt: date,
            claimStatus: 'pending',
            claimMonth: date.slice(0, 7),
            totalClaimAmount: coveredTotal,
            totalPatientShare: 0,
            // The sale is final locally. This only says the server mirror has not answered yet.
            syncState: 'queued',
          }
        : undefined,
      posSaleId,
    };

    // Controlled register: written BEFORE the batch decrements so the first movement of an item in
    // a branch can seed its opening row from the shelf count. Every controlled sale line gets a
    // row, even when no registry prescription was captured (older/overridden flows) - the register
    // is the stock audit trail, not a prescription report.
    saleLines
      .filter((line) => line.controlledStatus)
      .forEach((line) => {
        recordControlledMovement({
          kind: 'dispense',
          itemId: line.itemId,
          itemNameEn: line.itemNameEn,
          itemNameAr: line.itemNameAr,
          batchNo: line.batchNo,
          expiryDate: line.expiryDate,
          baseQty: line.baseQty ?? line.qty,
          branchId: invoice.costCenterId,
          prescriptionId: prescription?.registryId,
          prescriptionNo: prescription?.prescriptionId,
          prescriberName: prescription?.prescriberName,
          patientNationalId: prescription?.patientNationalId,
          invoiceId: invoice.id,
          invoiceNo,
          saleLineId: line.id,
          pharmacist: settings.cashierName,
        });
      });

    lines.forEach((l) => decrementBatch(l.batchId, l.baseQty ?? l.qty));
    // Item card cost follows the batch actually sold: write each sold line's batch unit cost
    // back to the item master cost price (latest sale wins over the receiving-time average).
    {
      const costByItem = new Map<string, number>();
      for (const line of saleLines) {
        if (line.unitCostPrice !== undefined) costByItem.set(line.itemId, line.unitCostPrice);
      }
      if (costByItem.size > 0) {
        useCatalogStore.setState((s) => ({
          items: s.items.map((i) => {
            const c = costByItem.get(i.id);
            return c !== undefined ? { ...i, costPrice: c } : i;
          }),
        }));
      }
    }
    if (pointsRedeemed > 0) redeemPoints(customer.id, pointsRedeemed);
    if (pointsEarned > 0) earnPoints(customer.id, pointsEarned);
    recordSale(invoice);

    // Physical drawer: cash in this sale means it must open for change. Fire and forget - a
    // printer/drawer fault must never undo a sale that is already recorded.
    if (shouldOpenDrawer(settledPayments, hardware, 'sale')) {
      hardwareApi.openCashDrawer(`sale ${invoiceNo}`).catch((err) => console.warn('Cash drawer failed:', err));
    }
    // Customer displays: thank-you ONLY here - the invoice is recorded (recordSale above) and
    // payment has settled. Payment failures/cancels return earlier and never reach this block.
    // Guarded per invoice so a duplicate completion event cannot re-trigger the display.
    if (thankYouShownForInvoiceRef.current !== invoiceNo) {
      thankYouShownForInvoiceRef.current = invoiceNo;
      paidDisplayUntilRef.current = Date.now() + 10_000;
      useCustomerDisplayStore.getState().showThankYou({
        invoiceTotal: t.totalInclVat,
        paidAmount: patientDue,
        changeDue,
        wasfatyCovered: coveredTotal,
        invoiceNo,
      });
      if (hardware.customerDisplayConnection !== 'disabled') {
        const [line1, line2] = customerDisplayThankYouFrame(t.totalInclVat);
        displaySeqRef.current += 1;
        const seqAtPaid = displaySeqRef.current;
        hardwareApi.showCustomerDisplay(line1, line2).catch(() => undefined);
        // Back to the pole welcome frame after 10s, unless a new scan superseded it meanwhile.
        setTimeout(() => {
          if (displaySeqRef.current !== seqAtPaid) return;
          hardwareApi.showCustomerDisplay(settings.storeNameEn || 'WELCOME', 'SCAN ITEM').catch(() => undefined);
          displaySeqRef.current += 1;
        }, 10_000);
      }
    }

    // Best-effort record of incentive/profit bonus granted on this sale. Never blocks the sale
    // (same "never block a sale" principle as the ZATCA submission and dotnet-pos mirror above).
    const incentiveLines = saleLines
      .filter((l) => (l.incentiveAmount ?? 0) > 0)
      .map((l) => ({
        itemId: l.itemId,
        barcode: itemById(l.itemId)?.barcode,
        posItemId: l.posItemId,
        itemNameEn: l.itemNameEn,
        qty: l.qty,
        saleAmount: l.netExclVat,
        incentiveType: l.incentiveType ?? 'percent',
        rate: l.incentiveRate ?? 0,
        incentiveAmount: l.incentiveAmount ?? 0,
        incentiveItemId: useIncentiveStore.getState().activeRuleFor(itemById(l.itemId)?.barcode ?? l.itemId, date.slice(0, 10))?.id,
      }));
    if (incentiveLines.length > 0) {
      incentiveApi
        .recordIncentive({
          saleId: invoice.id,
          posSaleId,
          invoiceNo,
          invoiceDate: date,
          cashierName: settings.cashierName,
          lines: incentiveLines,
        })
        .catch((err) => console.warn('incentive record failed (sale still completed):', err));
    }

    // Advance the prescription registry only after the sale itself is recorded: a cancelled payment
    // means nothing was dispensed, so the remaining quantity and refill counters must stay untouched.
    if (prescriptionDispense) {
      recordPrescriptionDispense(prescriptionDispense.registryId, {
        id: crypto.randomUUID(),
        invoiceId: invoice.id,
        invoiceNo,
        dispensedAt: date,
        dispensedBy: settings.cashierName,
        overrideReason: prescriptionDispense.overrideReason,
        // Batch and expiry belong to the fill, not the prescription: a later refill can come from a
        // different batch, and the label has to state the one actually handed over today.
        lines: prescriptionDispense.dispenseLines.map((line) => {
          const cartLine = lines.find((candidate) => candidate.itemId === line.itemId);
          return {
            ...line,
            batchNo: cartLine?.batchNo,
            expiryDate: cartLine?.expiryDate,
          };
        }),
      });
    }

    // Mirror the dispense to this app's provider-neutral Wasfaty API. The sale is already final:
    // this is best-effort and a failure is queued, never reversed (same rule as the sale backup).
    if (activeSession) {
      const dispenseLines: WasfatyDispenseLineInput[] = saleLines
        .filter((line) => line.nupcoCode !== undefined && line.claimAmount !== undefined)
        .map((line) => ({
          lineId: line.id,
          nupcoCode: line.nupcoCode!,
          itemId: line.itemId,
          itemNameEn: line.itemNameEn,
          itemNameAr: line.itemNameAr,
          batchNo: line.batchNo,
          expiryDate: line.expiryDate ?? undefined,
          qty: line.qty,
          unit: line.unit,
          nupcoUnitPrice: line.nupcoUnitPrice ?? line.unitPrice,
          patientShare: line.patientShare ?? 0,
          claimAmount: line.claimAmount ?? 0,
        }));
      const dispenseInput = {
        saleId: invoice.id,
        invoiceNo,
        session: activeSession,
        lines: dispenseLines,
        invoiceTotalInclVat: invoice.totalInclVat,
        claimTotal: coveredTotal,
        currency: settings.currency,
      };
      wasfatyApi.createWasfatyDispense(dispenseInput)
        .then((result) => {
          patchInvoiceWasfaty(invoice.id, {
            dispenseId: result.dispense.id,
            nupcoPrescriptionId: result.dispense.nupcoPrescriptionId,
            nupcoDispenseId: result.dispense.nupcoDispenseId,
            status: result.dispense.status,
            claimStatus: result.claim?.status,
            claimMonth: result.claim?.month,
            syncState: 'synced',
          });
        })
        .catch((err) => {
          console.warn('Wasfaty dispense mirror failed, queued for retry:', err);
          patchInvoiceWasfaty(invoice.id, { syncState: 'queued' });
          usePendingSyncStore.getState().enqueue({
            kind: 'wasfatyDispense',
            payload: { invoiceId: invoice.id, input: dispenseInput },
          });
        });
    }

    clear();
    setPrescription(null);
    setPrescriptionDispense(null);
    setIsSubmittingSale(false);
    setPaymentOpen(false);
    // The money is settled, but directions are often prepared after payment in a real pharmacy.
    // When at least one sold item has suitable directions linked (or one was already chosen in the
    // cart), show the dedicated step before the receipt; otherwise go straight to the receipt.
    const wantsDirections =
      hasDosages(invoice.lines) ||
      invoice.lines.some((line) => (itemById(line.itemId)?.dosageIds?.length ?? 0) > 0);
    if (wantsDirections) setDirectionsSale(invoice);
    else setReceipt(invoice);
  }

  // The label is built at click time from the registry, not from the cart, so it states the exact
  // fill (quantity, batch, expiry) that was recorded and the refills left AFTER it.
  function openPrescriptionLabels(invoice: SaleHeader) {
    const registryId = invoice.prescription?.registryId;
    if (!registryId) return;
    const rx = usePrescriptionStore.getState().byId(registryId);
    if (!rx) return;
    setPrescriptionLabels(
      buildPrescriptionLabels({
        prescription: rx,
        store: {
          nameEn: settings.storeNameEn,
          nameAr: settings.storeNameAr,
          address: settings.address,
          phone: settings.storePhone,
        },
      }),
    );
  }

  // Rebuilds the immediately-shown receipt from the same patches the store just applied, so the
  // receipt/print sheet in this session match the saved sale without a second store read.
  function applyDosagePatches(invoice: SaleHeader, patches: DosagePatch[]): SaleHeader {    const dosageByLine = new Map(patches.map((patch) => [patch.lineId, patch.dosage]));
    return {
      ...invoice,
      lines: invoice.lines.map((line) =>
        dosageByLine.has(line.id) ? { ...line, dosage: dosageByLine.get(line.id) } : line,
      ),
    };
  }

  return (
    <Box sx={{ px: 2, py: 1.5, display: 'flex', flexDirection: 'column', gap: 1, height: '100%', minHeight: 0 }}>
      <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
        <Box sx={{ position: 'relative', flex: 1 }}>
          <TextField
            inputRef={inputRef}
            autoFocus
            fullWidth
            label={tr(priceCheckMode ? 'Price check - scan barcode / GS1' : 'Scan barcode or type item name / SKU, then Enter')}
            value={scanValue}
            disabled={isScanning}
            onChange={(e) => {
              setScanValue(e.target.value);
              setHighlightedIndex(-1);
            }}
            onFocus={() => setIsSearchFocused(true)}
            onBlur={() => setIsSearchFocused(false)}
            onKeyDown={handleScanKeyDown}
            slotProps={{
              input: {
                endAdornment: isScanning ? (
                  <InputAdornment position="end">
                    <CircularProgress size={18} />
                  </InputAdornment>
                ) : undefined,
              },
            }}
          />
          {dropdownOpen && (
            <Paper
              elevation={4}
              sx={{ position: 'absolute', top: '100%', insetInlineStart: 0, insetInlineEnd: 0, zIndex: 20, mt: 0.5, maxHeight: 320, overflow: 'auto' }}
            >
              <List dense disablePadding>
                {suggestions.map((item, i) => (
                  <ListItemButton
                    key={item.id}
                    selected={i === highlightedIndex}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickFromSuggestions(item)}
                  >
                    <ListItemText
                      primary={item.nameEn}
                      secondary={`${item.nameAr} · ${itemCodes(item).join(' / ')}${materialCaption(item.id) ? ` · ${materialCaption(item.id)}` : ''} · ${stockCaption(item)}`}
                    />
                  </ListItemButton>
                ))}
              </List>
            </Paper>
          )}
        </Box>
        <Stack
          direction="row"
          spacing={1}
          sx={{ alignItems: 'stretch', justifyContent: 'end', flexWrap: 'wrap' }}
        >
          <Button
            variant={priceCheckMode ? 'contained' : 'outlined'}
            aria-pressed={priceCheckMode}
            aria-label={tr('Price check - scan without adding to sale')}
            sx={{ minWidth: 150, height: 56, px: 1.5, justifyContent: 'center' }}
            onClick={() => {
              setPriceCheckMode((value) => !value);
              setPriceCheckResult(null);
              inputRef.current?.focus();
            }}
          >
            <T>Price check</T>
          </Button>
          {/* Customer and Wasfaty describe WHO the basket is for, so they sit beside the scan field
              as two equal-height controls. Keeping them one row high leaves the vertical space to
              the cart, where the cashier actually works. */}
          <Button
            variant="outlined"
            aria-label={tr('Select customer')}
            sx={{ justifyContent: 'start', textTransform: 'none', minWidth: 168, height: 56, py: 0, px: 1.5 }}
            onClick={() => setCustomerDialogOpen(true)}
          >
            <Stack sx={{ alignItems: 'flex-start', minWidth: 0 }}>
              <Typography variant="body2" noWrap sx={{ fontWeight: 600, fontSize: '1rem', maxWidth: 148 }}>
                {customer.nameEn} {customer.tier !== 'normal' ? `(${customer.tier})` : ''}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ fontSize: '0.8125rem', maxWidth: 148 }}>
                {customer.phone
                  ? `${customer.phone} · ${customerPointsBalance} pts`
                  : tr("Walk-in sale")}
              </Typography>
            </Stack>
          </Button>
          <Button
            variant={wasfatySession ? 'contained' : 'outlined'}
            color={wasfatySession ? 'primary' : 'inherit'}
            startIcon={<LocalPharmacyOutlinedIcon />}
            aria-label={wasfatySession ? tr('Wasfaty dispense in progress') : tr('Start Wasfaty dispense')}
            sx={{
              justifyContent: 'start', textTransform: 'none', minWidth: 'auto', height: 56, py: 0, px: 1.5,
              // Keep the pharmacy icon close to the label text (MUI default end margin is 8px).
              '& .MuiButton-startIcon': { mr: 0.5, ml: 0 },
            }}
            onClick={() => setWasfatyDialogOpen(true)}
          >
            <Stack sx={{ alignItems: 'flex-start', minWidth: 0 }}>
              <Typography variant="body2" noWrap sx={{ fontWeight: 600, fontSize: '1rem', maxWidth: 190 }}>
                {wasfatySession ? `${tr("Wasfaty · ")}${wasfatySession.prescriptionNo}` : tr("Wasfaty / وصفتي")}
              </Typography>
              <Typography
                variant="caption"
                noWrap
                color={wasfatySession ? 'inherit' : 'text.secondary'}
                sx={{ fontSize: '0.8125rem', maxWidth: 190, opacity: wasfatySession ? 0.85 : 1 }}
              >
                {wasfatySession
                  ? `${tr("Patient ")}${maskNationalId(wasfatySession.patientNationalId)} · ${coveredLines.length} covered`
                  : tr("NUPCO covered sale")}
              </Typography>
            </Stack>
          </Button>
        </Stack>
      </Stack>

      {wasfatySession && (
        <Alert
          severity="info"
          icon={<LocalPharmacyOutlinedIcon fontSize="small" />}
          action={
            <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexShrink: 0 }}>
              {unmappedWasfaty.length > 0 && (
                <Button
                  color="warning"
                  size="small"
                  variant="contained"
                  onClick={() => navigate('/wasfaty-mapping')}
                >
                  <T>Map items</T>
                </Button>
              )}
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  endWasfaty();
                  notify('Wasfaty dispense cancelled — the basket is now a normal retail sale.', 'warning');
                }}
                sx={{ textTransform: 'none' }}
              >
                <T>Cancel Wasfaty</T>
              </Button>
            </Stack>
          }
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            <T>Wasfaty dispense in progress · prescription</T> {wasfatySession.prescriptionNo}
          </Typography>
          <Typography variant="caption" component="div">
            {coveredLines.length > 0
              ? `${coveredLines.length}${tr(" line(s) covered by NUPCO · SAR ")}${formatMoney(coveredTotal)}${tr("; the patient pays SAR ")}${formatMoney(patientDue)}.`
              : tr("No item on the counter is on the NUPCO approved list yet — covered items are invoiced at the approved price and paid by Wasfaty.")}
          </Typography>
          {unmappedWasfaty.length > 0 && (
            <Typography variant="caption" component="div" color="warning.dark" sx={{ mt: 0.5 }}>
              <T>Blocked until mapped:</T> {unmappedWasfaty.join(', ')}<T>. Checkout will not charge the patient for these.</T>
            </Typography>
          )}
        </Alert>
      )}

      <Dialog open={reserveOpen} onClose={() => setReserveOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle><T>Reserve for pickup</T></DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <Typography variant="body2" color="text.secondary">
              {customer.nameEn || customer.nameAr} · {lines.length} {tr('line(s)')} · {formatMoney(totals().totalInclVat)} SAR
            </Typography>
            <TextField
              select
              size="small"
              label={tr('Channel')}
              value={pickupChannel}
              onChange={(e) => setPickupChannel(e.target.value)}
              fullWidth
            >
              <MenuItem value="phone"><T>Phone</T></MenuItem>
              <MenuItem value="whatsapp"><T>WhatsApp</T></MenuItem>
              <MenuItem value="web"><T>Web</T></MenuItem>
              <MenuItem value="branch"><T>Branch</T></MenuItem>
              <MenuItem value="platform"><T>Platform</T></MenuItem>
            </TextField>
            <TextField
              label={tr('Notes (optional)')}
              value={pickupNotes}
              onChange={(e) => setPickupNotes(e.target.value)}
              size="small"
              multiline
              rows={2}
              placeholder={tr('e.g. Customer will collect after 6 PM')}
              fullWidth
            />
            <Typography variant="caption" color="text.secondary">
              <T>The order stays visible to every cashier in this branch until collected or deleted. Stock is not deducted until the sale completes.</T>
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setReserveOpen(false)}><T>Cancel</T></Button>
          <Button variant="contained" color="secondary" onClick={reserveForPickup}>
            <T>Reserve</T>
          </Button>
        </DialogActions>
      </Dialog>

      <CustomerLookupDialog
        open={customerDialogOpen}
        onClose={() => setCustomerDialogOpen(false)}
        onSelect={(selected) => {
          setCustomer(selected);
          // Selecting a customer (incl. Walk-in) means a sale is being built, so price-check
          // mode ends here: the scan label returns to barcode scan-for-sale and the next scan
          // adds to the cart instead of opening the price-check dialog.
          setPriceCheckMode(false);
          setPriceCheckResult(null);
        }}
      />
      <WasfatyCaptureDialog
        open={wasfatyDialogOpen}
        initialPatientId={customer.nationalId}
        onClose={() => setWasfatyDialogOpen(false)}
        onStart={(session) => {
          startWasfaty({ ...session, pharmacistId: settings.cashierName });
          setWasfatyDialogOpen(false);
          notify(
            `Wasfaty dispense started for prescription ${session.prescriptionNo}. Covered items are settled by NUPCO.`,
            'success',
          );
        }}
      />

      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          variant="outlined"
          onClick={holdCurrentCart}
          disabled={lines.length === 0 || isSubmittingSale}
          aria-label={tr('Hold sale')}
        >
          <T>Hold sale</T>
        </Button>
        <Button
          variant="outlined"
          color="secondary"
          onClick={() => setReserveOpen(true)}
          disabled={lines.length === 0 || isSubmittingSale}
          aria-label={tr('Reserve for pickup')}
        >
          <T>Reserve for pickup</T>
        </Button>
        {pickupOrders.length > 0 && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
            <Typography variant="caption" color="text.secondary"><T>Pickup orders</T></Typography>
            {pickupOrders.map((held) => (
              <Paper key={held.id} variant="outlined" sx={{ px: 0.75, py: 0.25, display: 'flex', alignItems: 'center', gap: 0.5, borderColor: 'secondary.main' }}>
                <Button
                  size="small"
                  color="secondary"
                  onClick={() => recallHeldCart(held.id)}
                  disabled={lines.length > 0 || isSubmittingSale}
                  aria-label={`${tr('Recall pickup')} ${held.pickupReference ?? held.label}`}
                  sx={{ textTransform: 'none' }}
                >
                  {held.pickupReference} · {held.label}
                </Button>
                <IconButton
                  size="small"
                  onClick={() => removeHeldCartSnapshot(held.id)}
                  aria-label={`${tr('Delete')} ${held.pickupReference ?? held.label}`}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Paper>
            ))}
          </Box>
        )}
        {heldCarts.length > 0 && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', flex: 1 }}>
            <Typography variant="caption" color="text.secondary"><T>Held sales</T></Typography>
            {heldCarts.map((held) => (
              <Paper key={held.id} variant="outlined" sx={{ px: 0.75, py: 0.25, display: 'flex', alignItems: 'center', gap: 0.5 }}>
                <Button
                  size="small"
                  onClick={() => recallHeldCart(held.id)}
                  disabled={lines.length > 0 || isSubmittingSale}
                  aria-label={`${tr('Recall')} ${held.label}`}
                  sx={{ textTransform: 'none' }}
                >
                  {held.label}
                </Button>
                <IconButton
                  size="small"
                  onClick={() => removeHeldCartSnapshot(held.id)}
                  aria-label={`${tr('Delete')} ${held.label}`}
                >
                  <DeleteOutlineIcon fontSize="small" />
                </IconButton>
              </Paper>
            ))}
          </Box>
        )}
      </Stack>

      {cartInteractions.length > 0 && (
        <Alert
          severity={cartInteractions.some((h) => h.severity === 'contraindicated' || h.severity === 'major') ? 'error' : 'warning'}
          sx={{ py: 0.25 }}
        >
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            <T>Drug interaction warning</T> ({cartInteractions.length})
          </Typography>
          {cartInteractions.slice(0, 3).map((h) => (
            <Typography key={`${h.ruleId}-${h.itemAId}-${h.itemBId}`} variant="caption" sx={{ display: 'block' }}>
              [{h.severity}] {h.itemAName} + {h.itemBName} — {h.effectEn}
              {h.recommendationEn ? ` (${h.recommendationEn})` : ''}
            </Typography>
          ))}
          {cartInteractions.length > 3 && (
            <Typography variant="caption" color="text.secondary">
              +{cartInteractions.length - 3} <T>more</T>
            </Typography>
          )}
        </Alert>
      )}

      <Paper variant="outlined" sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Table stickyHeader size="small" sx={{ '& th, & td': { px: 1.25 } }}>
          <TableHead>
            <TableRow sx={{ '& th': { whiteSpace: 'nowrap', py: 0.75, borderBottom: 'none' } }}>
              <TableCell><T>Item</T></TableCell>
              <TableCell sx={{ minWidth: 160 }}><T>Directions</T></TableCell>
              <TableCell><T>Batch / Expiry</T></TableCell>
              <TableCell align="right"><T>Qty</T></TableCell>
              <TableCell align="right"><T>Sale Price</T></TableCell>
              <TableCell align="right"><T>Cost Price</T></TableCell>
              <TableCell align="right"><T>Discount</T></TableCell>
              <TableCell align="right"><T>VAT</T></TableCell>
              <TableCell align="right"><T>Total</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {lines.length === 0 && (
              <TableRow>
                <TableCell colSpan={10}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>Cart is empty — scan an item to begin a sale.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {lines.map((l) => (
              <TableRow
  key={l.id}
  hover
  selected={selectedLineId === l.id}
  onClick={() => setSelectedLineId(l.id)}
  onFocus={() => setSelectedLineId(l.id)}
  sx={{ '& td': { py: 0.5 } }}
>
                <TableCell sx={{ minWidth: 240 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{l.itemNameEn}</Typography>
                  {l.itemNameAr && (
                    <Typography
                      variant="caption"
                      color="text.secondary"
                      dir="rtl"
                      sx={{ display: 'block', textAlign: 'left' }}
                    >
                      {l.itemNameAr}
                    </Typography>
                  )}
                  {materialCaption(l.itemId) && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {materialCaption(l.itemId)}
                    </Typography>
                  )}
                  {(l.offerLabel || l.wasfaty) && (
                    <Stack direction="row" spacing={0.5} sx={{ mt: 0.75, flexWrap: 'wrap' }}>
                      {l.offerLabel && <Chip size="small" color="secondary" variant="outlined" label={l.offerLabel} />}
                      {l.wasfaty && (
                        <Chip
                          size="small"
                          color={l.nupcoCode ? 'primary' : 'warning'}
                          variant="outlined"
                          label={l.nupcoCode
                            ? <>{tr("Wasfaty · ")}<Box component="span" dir="ltr" sx={{ unicodeBidi: 'isolate' }}>{l.nupcoCode}</Box></>
                            : tr("Wasfaty · no NUPCO code")}
                        />
                      )}
                    </Stack>
                  )}
                  {!!l.serials?.length && (
                    <Tooltip
                      title={
                        <span style={{ whiteSpace: 'pre-line' }}>
                          {l.serials.map((s) => `SN ${s.serialNo} · ${s.batchNo}`).join('\n')}
                          {'\n'}<T>Each pack is reported to RSD once this sale completes.</T>
                        </span>
                      }
                    >
                      <Chip
                        size="small"
                        color="success"
                        variant="outlined"
                        label={`RSD · ${l.serials.length} serial${l.serials.length === 1 ? '' : 's'}`}
                        sx={{ mt: 0.75 }}
                      />
                    </Tooltip>
                  )}
                </TableCell>
                <TableCell>
                  {l.dosage ? (
                    <Stack spacing={0.25} sx={{ maxWidth: 240 }}>
                      <Typography variant="caption" sx={{ fontWeight: 600 }}>
                        {l.dosage.textEn}
                      </Typography>
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        dir="rtl"
                        sx={{ display: 'block', textAlign: 'left' }}
                      >
                        {l.dosage.textAr}
                      </Typography>
                      <Button
                        size="small"
                        onClick={() => setDosageLineId(l.id)}
                        sx={{ alignSelf: 'flex-start', minWidth: 0, px: 0.5 }}
                      >
                        <T>Change</T>
                      </Button>
                    </Stack>
                  ) : (
                    <Tooltip
                      title={
                        (itemById(l.itemId)?.dosageIds?.length ?? 0) === 0
                          ? 'No dosage instructions are linked to this item.'
                          : 'Optional — choose the patient directions for this line.'
                      }
                    >
                      <span>
                        <Button
                          size="small"
                          startIcon={<MedicationOutlinedIcon fontSize="small" />}
                          disabled={(itemById(l.itemId)?.dosageIds?.length ?? 0) === 0}
                          onClick={() => setDosageLineId(l.id)}
                          sx={{ whiteSpace: 'nowrap' }}
                        >
                          <T>Directions</T>
                        </Button>
                      </span>
                    </Tooltip>
                  )}
                </TableCell>
                <TableCell sx={{ whiteSpace: 'nowrap' }}>
                  <Typography variant="caption">
                    {l.batchNo} · {l.expiryDate ?? tr("No expiry")}
                  </Typography>
                  {isNearExpiry(l.expiryDate) && <Chip size="small" color="warning" label={tr('Near expiry')} sx={{ ml: 0.5 }} />}
                </TableCell>
                <TableCell align="right">
                  {/* Packed items: the cashier can sell a box, a strip or loose tablets from the
                      same line. Switching unit keeps the physical quantity and re-derives the
                      price from the box price (see cartStore.setLinePackLevel). */}
                  {itemById(l.itemId)?.pack && (
                    <Tooltip
                      title={
                        (l.serials?.length ?? 0) > 0
                          ? 'Selling unit is fixed for packs scanned from a DataMatrix.'
                          : ''
                      }
                    >
                      <span>
                        <Select
                          size="small"
                          variant="standard"
                          value={l.packLevel ?? 'box'}
                          disabled={(l.serials?.length ?? 0) > 0}
                          onChange={(e) => setLinePackLevel(l.id, e.target.value as PackLevel)}
                          aria-label={`Selling unit for ${l.itemNameEn}`}
                          inputProps={{ 'aria-label': `Selling unit for ${l.itemNameEn}` }}
                          sx={{ fontSize: 12, display: 'block', ml: 'auto', mb: 0.25, minWidth: 72 }}
                        >
                          {SELLABLE_PACK_LEVELS.map((level) => (
                            <MenuItem key={level} value={level} sx={{ fontSize: 13 }}>
                              {PACK_LEVEL_LABEL_PLURAL[level]}
                            </MenuItem>
                          ))}
                        </Select>
                      </span>
                    </Tooltip>
                  )}
                  <TextField
                    type="number"
                    size="small"
                    value={l.qty}
                    onChange={(e) => {
                      const requested = Number(e.target.value) || 1;
                      const { appliedQty } = updateQty(l.id, requested);
                      if (appliedQty < requested) {
                        const serialCount = l.serials?.length ?? 0;
                        if (serialCount > 0) {
                          notify(
                            `This line has ${serialCount} scanned serial${serialCount === 1 ? '' : 's'}. Scan another pack to sell more than that.`,
                            'warning',
                          );
                          return;
                        }
                        const lineItem = itemById(l.itemId);
                        const levelLabel = l.packLevel ? PACK_LEVEL_LABEL_PLURAL[l.packLevel] : 'units';
                        notify(
                          `Only ${formatQty(appliedQty)} ${levelLabel.toLowerCase()} in stock for ${l.itemNameEn} (requested ${formatQty(requested)}).`,
                          'warning',
                          lineItem ? { label: 'Check other branches', onClick: () => setBranchStockItem(lineItem) } : undefined
                        );
                      }
                    }}
                    slotProps={{
                      htmlInput: {
                        min: 1,
                        max: (l.serials?.length ?? 0) > 0 ? l.serials!.length : l.qtyAvailable,
                        style: { width: 50, textAlign: 'right' },
                      },
                    }}
                  />
                  {l.packLevel && l.packLevel !== 'tablet' && l.baseQty > 0 && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      = {formatQty(l.baseQty)} <T>tablets</T>
                    </Typography>
                  )}
                </TableCell>
                <TableCell align="right">{formatUnitPrice(l.unitPrice)}</TableCell>
                <TableCell align="right">
                  {(() => {
                    // Cost per SELLING unit: batch cost is stored per base unit (tablet).
                    const pack = itemById(l.itemId)?.pack;
                    const per = pack && l.packLevel ? tabletsPerUnit(pack, l.packLevel) : 1;
                    return formatUnitPrice((l.unitCostPrice ?? 0) * per);
                  })()}
                </TableCell>
                <TableCell align="right">
                  {/* A promotional offer and a cashier-entered manual discount stacking on the
                      same line lets the till under-charge well past what either discount alone
                      allows - so once a line is actively earning its offer, manual discount is
                      off the table for it rather than stacking on top. */}
                  <Tooltip title={l.offerLabel ? 'Manual discount is unavailable while this item has an active offer.' : ''}>
                    <span>
                      <Button
                        size="small"
                        color={l.manualDiscountValue ? 'secondary' : 'inherit'}
                        startIcon={<DiscountOutlinedIcon fontSize="small" />}
                        disabled={!!l.offerLabel}
                        aria-label={`Line discount for ${l.itemNameEn}`}
                        onClick={(e) => setDiscountEditor({ anchorEl: e.currentTarget, lineId: l.id })}
                      >
                        {l.discountAmount > 0 ? `-${formatMoney(l.discountAmount)}` : '—'}
                      </Button>
                    </span>
                  </Tooltip>
                </TableCell>
                <TableCell align="right">{formatMoney(l.vatAmount)}</TableCell>
                <TableCell align="right">
                  <Typography sx={{ fontWeight: 600 }}>{formatMoney(l.totalInclVat)}</Typography>
                </TableCell>
                <TableCell align="right">
                  <IconButton size="small" aria-label={`Remove ${l.itemNameEn} from sale`} onClick={(e) => {
  e.stopPropagation();
  if (selectedLineId === l.id) setSelectedLineId(null);
  removeLine(l.id);
}}>
                    <DeleteOutlineIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      <Paper variant="outlined" sx={{ px: 2, py: 1 }}>
        <Stack direction="row" spacing={3} sx={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <Stack spacing={0.25} sx={{ minWidth: 220 }}>
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Typography variant="body2" color="text.secondary"><T>Subtotal</T></Typography>
              <Typography variant="body2">{formatMoney(t.subtotalExclVat)}</Typography>
            </Stack>
            <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
              <Typography variant="body2" color="text.secondary"><T>Discount</T></Typography>
              <Typography variant="body2">-{formatMoney(t.totalDiscount)}</Typography>
            </Stack>
            {t.vatByRate.map((b) => (
              <Stack key={b.rate} direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography variant="body2" color="text.secondary">
                  <T>VAT</T> {b.rate > 0 ? `(${(b.rate * 100).toFixed(0)}%)` : tr("(zero-rated)")}
                </Typography>
                <Typography variant="body2">{formatMoney(b.vatAmount)}</Typography>
              </Stack>
            ))}
            {(() => {
              const totalIncentive = round2(lines.reduce((s, l) => {
                const rule = useIncentiveStore.getState().activeRuleFor(itemById(l.itemId)?.barcode ?? l.itemId);
                return s + computeLineIncentive({ incentiveItem: rule, qty: l.qty, netExclVat: l.netExclVat });
              }, 0));
              return totalIncentive > 0 ? (
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography variant="body2" color="success.main">
                    <T>Sales incentive (حافز)</T>
                  </Typography>
                  <Typography variant="body2" color="success.main">{formatMoney(totalIncentive)}</Typography>
                </Stack>
              ) : null;
            })()}
            {wasfatySession && coveredTotal > 0 && (
              <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                <Typography variant="body2" color="primary">
                  <T>Wasfaty coverage</T>
                </Typography>
                <Typography variant="body2" color="primary">{formatMoney(coveredTotal)}</Typography>
              </Stack>
            )}
          </Stack>
          <Stack spacing={1} sx={{ alignItems: 'flex-end' }}>
            <Typography component="span" variant="h4" sx={{ fontWeight: 700 }}>
              <T>SAR</T> {formatMoney(t.totalInclVat)}
            </Typography>
            {wasfatySession && (
              <Typography variant="body2" color="text.secondary">
                <T>Patient pays SAR</T> {formatMoney(patientDue)}
              </Typography>
            )}
            <Button
              variant="contained"
              size="large"
              disabled={lines.length === 0 || settings.branchIsActive === false || settings.branchConfigured === false}
              onClick={startCheckout}
            >
              <T>Checkout</T>
            </Button>
          </Stack>
        </Stack>
      </Paper>

      <BatchPickerDialog
        open={picker.open}
        item={picker.item}
        batches={picker.batches}
        expiredBatches={picker.expiredBatches}
        scannedBatchId={picker.scannedBatchId}
        onPick={pickBatch}
        onClose={() => setPicker({ open: false, item: null, batches: [], expiredBatches: [] })}
      />
      <ItemPickerDialog
        open={itemPicker.open}
        items={itemPicker.items}
        onPick={pickScannedItem}
        onClose={() => setItemPicker({ open: false, items: [], scan: '' })}
      />
      <PaymentDialog
        open={paymentOpen}
        totalDue={wasfatySession ? patientDue : t.totalInclVat}
        pointsBalance={customerPointsBalance}
        wasfaty={
          wasfatySession
            ? { session: wasfatySession, coveredAmount: coveredTotal, invoiceTotal: t.totalInclVat }
            : null
        }
        isSubmitting={isSubmittingSale}
        onCancel={() => setPaymentOpen(false)}
        onConfirm={completeSale}
      />
      <DosagePickerDialog
        open={!!dosageLineId}
        item={dosageItem}
        selectedCode={dosageLine?.dosage?.code}
        onPick={(dosage) => {
          if (dosageLineId) setLineDosage(dosageLineId, dosage);
          setDosageLineId(null);
        }}
        onClose={() => setDosageLineId(null)}
      />
      <DirectionsCheckoutDialog
        key={directionsSale?.id ?? 'directions'}
        open={!!directionsSale}
        invoice={directionsSale}
        onConfirm={(patches) => {
          if (!directionsSale) return;
          updateInvoiceDosages(directionsSale.id, patches);
          const updated = applyDosagePatches(directionsSale, patches);
          setDirectionsSale(null);
          setReceipt(updated);
        }}
        onSkip={() => {
          const current = directionsSale;
          setDirectionsSale(null);
          if (current) setReceipt(current);
        }}
      />
      <ReceiptView
        open={!!receipt}
        invoice={receipt}
        onOpenDosages={(autoPrint) => {
          // Close the receipt FIRST: the direction label is its own print job, and two visible
          // print areas would otherwise be sent to the printer together.
          const current = receipt;
          if (!current) return;
          setReceipt(null);
          setDosageInvoice(current);
          setDosageAutoPrint(autoPrint);
        }}
        onOpenPrescriptionLabel={
          receipt?.prescription?.registryId
            ? () => {
                const current = receipt;
                if (!current) return;
                setReceipt(null);
                openPrescriptionLabels(current);
              }
            : undefined
        }
        onClose={() => setReceipt(null)}
      />
      {shortcutsOpen && (
        <KeyboardShortcutsDialog open onClose={() => setShortcutsOpen(false)} />
      )}
      {priceCheckResult && (
        <Suspense fallback={null}>
          <PriceCheckDialog
            open
            result={priceCheckResult}
            onClose={() => setPriceCheckResult(null)}
            onSelectItem={(itemId, query) => runPriceCheck(query, itemId)}
          />
        </Suspense>
      )}
      <DosagePrintView
        open={!!dosageInvoice}
        invoice={dosageInvoice}
        autoPrint={dosageAutoPrint}
        onClose={() => {
          setDosageInvoice(null);
          setDosageAutoPrint(false);
        }}
      />
      <PrescriptionLabelDialog
        open={prescriptionLabels.length > 0}
        labels={prescriptionLabels}
        batchKey={prescriptionLabels[0]?.key}
        onClose={() => setPrescriptionLabels([])}
      />
      <OtherBranchStockDialog open={!!branchStockItem} item={branchStockItem} onClose={() => setBranchStockItem(null)} />
      <PrescriptionCaptureDialog
        open={prescriptionDialogOpen}
        lines={controlledLines}
        patientNationalId={customer.nationalId}
        onCancel={() => setPrescriptionDialogOpen(false)}
        onConfirm={(result) => {
          // Mirror the captured sig onto the cart lines so the sale's directions sheet, the receipt
          // and the prescription label all tell the patient the same thing.
          lines.forEach((line) => {
            const dosage = result.dosagesByItemId[line.itemId];
            if (dosage) setLineDosage(line.id, dosage);
          });
          setPrescription(result.info);
          setPrescriptionDispense(result);
          setPrescriptionDialogOpen(false);
          setPaymentOpen(true);
        }}
      />
      {discountEditor && (
        <LineDiscountPopover
          anchorEl={discountEditor.anchorEl}
          type={lines.find((l) => l.id === discountEditor.lineId)?.manualDiscountType}
          value={lines.find((l) => l.id === discountEditor.lineId)?.manualDiscountValue}
          onApply={(discount) => setLineDiscount(discountEditor.lineId, discount)}
          onClose={() => setDiscountEditor(null)}
        />
      )}

      <Snackbar
        key={toastKey}
        open={!!toast}
        autoHideDuration={4500}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        {toast ? (
          <Alert
            severity={toast.severity}
            onClose={() => setToast(null)}
            sx={{ width: '100%' }}
            action={
              toast.action ? (
                <Button
                  variant="contained"
                  size="small"
                  onClick={() => {
                    toast.action!.onClick();
                    setToast(null);
                  }}
                  sx={{
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                    '&:hover': { bgcolor: 'primary.dark' },
                  }}
                >
                  {toast.action.label}
                </Button>
              ) : undefined
            }
          >
            {toast.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </Box>
  );
}
