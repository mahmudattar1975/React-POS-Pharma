// Create/edit form for the Item Master page. Field order follows the legacy PowerBuilder window
// `w_scrn_stock_data` (phstock.pbl) closely enough that a user migrating from it can find the same
// blocks: identification (item no / barcode / GTIN / registration / customs / scientific name),
// names, classification (category / unit / location / carton / manufacturer / vendor), pricing and
// tax, then stock limits and status. The stock figures at the bottom are read-only and always
// derived from batches/movements - the legacy screen stored them on the item row, which is exactly
// the drift this app avoids.
//
// Presentation: each block is a titled card so a long master-data form stays scannable, the header
// and footer are pinned (only the body scrolls), and the pack ladder shows the derived strip/tablet
// prices as tiles rather than as a sentence - the owner can see what the POS will charge before
// saving. Labels and field ids are unchanged from the flat version so existing habits and any UI
// automation keep working.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Alert, Autocomplete, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControl,
  FormControlLabel, FormHelperText, IconButton, InputAdornment, InputLabel, MenuItem, Paper, Select, Stack, Switch,
  TextField, Typography, useMediaQuery, useTheme,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import CloseIcon from '@mui/icons-material/Close';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import QrCode2OutlinedIcon from '@mui/icons-material/QrCode2Outlined';
import QrCode2RoundedIcon from '@mui/icons-material/QrCode2Rounded';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import LayersOutlinedIcon from '@mui/icons-material/LayersOutlined';
import SellOutlinedIcon from '@mui/icons-material/SellOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import MedicationOutlinedIcon from '@mui/icons-material/MedicationOutlined';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import { createScientificMaterial, getItemScientificMaterials, searchScientificMaterials } from '../../api/scientificMaterialApi';
import { useScientificMaterialStore } from '../../store/scientificMaterialStore';
import { createCategory } from '../../api/itemCategoryApi';
import { createUnit } from '../../api/unitApi';
import { createBrand } from '../../api/brandApi';
import { createLocation } from '../../api/locationApi';
import { useItemCategoryStore } from '../../store/itemCategoryStore';
import { useUnitStore } from '../../store/unitStore';
import { useBrandStore } from '../../store/brandStore';
import { useLocationStore } from '../../store/locationStore';
import { usePurchasingStore } from '../../store/purchasingStore';
import { useManufacturerStore } from '../../store/manufacturerStore';
import VendorFormDialog from '../Purchasing/VendorFormDialog';
import ManufacturerFormDialog from './ManufacturerFormDialog';
import { looksLikeGs1, parseGs1 } from '../../utils/gs1';
import type { ScientificMaterial } from '../../types/scientificMaterial';
import type { Batch, Item, ItemCategory } from '../../types/catalog';
import type { Vendor } from '../../types/purchasing';
import type { Manufacturer } from '../../types/manufacturer';
import type { Unit } from '../../types/unit';
import type { Location } from '../../types/location';
import type { Brand } from '../../types/brand';
import type { ReceivingEvent } from '../../store/catalogStore';
import {
  EMPTY_ITEM_FORM, ITEM_VAT_RATES, codeConflictMessage, formPack, formToItemInput, isValidBarcode,
  itemMovementTotals, itemNumberOf, itemToForm, sharedCosmeticBarcodeOwner, validateItemForm,
  type ItemMasterFormValues,
} from '../../utils/itemMaster';
import { activeItemCategories, itemCategoryLabel, itemCategoryOptionLabel } from '../../utils/itemCategories';
import { matchesUnitText } from '../../utils/units';
import {
  manufacturerDisplayName,
  resolveCompanyNo,
} from '../../utils/manufacturers';
import {
  describePack, formatPackBreakdown, formatUnitPrice, priceForLevel, tabletsPerUnit, PACK_LEVELS,
  PACK_LEVEL_LABEL_PLURAL,
} from '../../utils/packUnits';
import { CONTROLLED_STATUS_LABEL, CONTROLLED_STATUS_OPTIONS } from '../../utils/controlledSubstances';
import { formatMoney, formatQty } from '../../utils/format';
import DosageLinkEditor from './DosageLinkEditor';

import { T, useT } from '../../i18n';
interface Props {
  open: boolean;
  item: Item | null; // null = creating a new item
  items: Item[];
  itemCategories: ItemCategory[];
  units: Unit[];
  locations: Location[];
  brands: Brand[];
  vendors: Vendor[];
  manufacturers: Manufacturer[];
  batches: Batch[];
  receivingLog: ReceivingEvent[];
  saleLines: { itemId: string; qty: number; returnedQty: number }[];
  onSave: (input: Omit<Item, 'id' | 'itemNo'>, stockFactor?: number) => void;
  // Opens the shelf-label dialog for this (already saved) item; absent for new items.
  onPrintLabels?: (item: Item) => void;
  onClose: () => void;
  error?: string | null;
  // True while the page posts the row through the import writer; disables the footer
  // actions so a slow server cannot be double-submitted.
  saving?: boolean;
}

// Two reusable field grids: most sections read best at three short columns on a wide dialog,
// while the identity/name rows are naturally pairs.
const FIELD_GRID = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))', md: 'repeat(3, minmax(0, 1fr))' },
};
const PAIR_GRID = {
  display: 'grid',
  gap: 2,
  gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
};

export default function ItemMasterFormDialog({
  open, item, items, itemCategories, units, locations, brands, vendors, manufacturers, batches, receivingLog, saleLines, onSave, onPrintLabels, onClose, error, saving,
}: Props) {
  const tr = useT();
  const [values, setValues] = useState<ItemMasterFormValues>(() =>
    item ? itemToForm(item, itemCategories) : EMPTY_ITEM_FORM
  );
  const upsertCategory = useItemCategoryStore((s) => s.upsertCategory);
  const upsertUnit = useUnitStore((s) => s.upsertUnit);
  const upsertBrand = useBrandStore((s) => s.upsertBrand);
  const upsertLocation = useLocationStore((s) => s.upsertLocation);
  const upsertMaterial = useScientificMaterialStore((s) => s.upsertMaterial);
  const addVendor = usePurchasingStore((s) => s.addVendor);
  const addManufacturer = useManufacturerStore((s) => s.addManufacturer);

  type QuickKind = 'category' | 'unit' | 'brand' | 'location' | 'vendor' | 'material' | 'manufacturer';
  const [quickKind, setQuickKind] = useState<QuickKind | null>(null);
  const [quickCode, setQuickCode] = useState('');
  const [quickEn, setQuickEn] = useState('');
  const [quickAr, setQuickAr] = useState('');
  const [quickParentCategoryId, setQuickParentCategoryId] = useState('');
  const [quickDescription, setQuickDescription] = useState('');
  const [quickActive, setQuickActive] = useState(true);
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState<string | null>(null);

  const [vendorDialogOpen, setVendorDialogOpen] = useState(false);
  const [manufacturerDialogOpen, setManufacturerDialogOpen] = useState(false);

  function openQuickAdd(kind: QuickKind) {
    if (kind === 'vendor') { setVendorDialogOpen(true); return; }
    if (kind === 'manufacturer') { setManufacturerDialogOpen(true); return; }
    setQuickKind(kind);
    setQuickCode('');
    setQuickEn('');
    setQuickAr('');
    setQuickParentCategoryId('');
    setQuickDescription('');
    setQuickActive(true);
    setQuickError(null);
  }

  async function saveQuickAdd() {
    if (!quickKind) return;
    if (!quickEn.trim() || !quickAr.trim()) {
      setQuickError(tr('English name and Arabic name are both required.'));
      return;
    }
    setQuickSaving(true);
    setQuickError(null);
    const payload = { code: quickCode.trim(), nameEn: quickEn.trim(), nameAr: quickAr.trim(), isActive: quickActive };
    try {
      if (quickKind === 'category') {
        const saved = await createCategory({ ...payload, parentCategoryId: quickParentCategoryId ? Number(quickParentCategoryId) : null });
        upsertCategory(saved);
        setValues((v) => ({ ...v, categoryId: String(saved.categoryId), category: itemCategoryLabel(saved) }));
      } else if (quickKind === 'unit') {
        const saved = await createUnit(payload);
        upsertUnit(saved);
        selectUnit(String(saved.unitId));
      } else if (quickKind === 'brand') {
        const saved = await createBrand(payload);
        upsertBrand(saved);
        patch('brandId', String(saved.brandId));
      } else if (quickKind === 'location') {
        const saved = await createLocation(payload);
        upsertLocation(saved);
        patch('location', saved.nameEn);
      } else if (quickKind === 'vendor') {
        const vendor = addVendor({
          nameAr: quickAr.trim(),
          nameEn: quickEn.trim(),
          phone: '',
        });
        patch('vendorNo', vendor.vendorNo);
      } else if (quickKind === 'material') {
        const saved = await createScientificMaterial({
          ...payload,
          description: quickDescription.trim() || null,
        });
        upsertMaterial(saved);
        addMaterialRow(saved);
      } else if (quickKind === 'manufacturer') {
        const created = addManufacturer({
          nameEn: quickEn.trim(),
          nameAr: quickAr.trim(),
          isActive: quickActive,
        });
        patch('manufacturerNo', created.companyNo);
      }
      setQuickKind(null);
    } catch (err) {
      setQuickError(err instanceof Error ? err.message : String(err));
    } finally {
      setQuickSaving(false);
    }
  }
  const [submitted, setSubmitted] = useState(false);
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));

  const errors = useMemo(
    () => validateItemForm(values, items, item?.id),
    [values, items, item?.id]
  );
  const hasErrors = Object.keys(errors).length > 0;
  const errorCount = Object.keys(errors).length;

  // Scientific-material links (many-to-many with per-material strength). Seeded from the item's
  // known links (names resolved from the offline master copy), then refreshed from SQL on open;
  // `linksLoaded` blocks saving an existing item before that refresh lands, so an offline/still-
  // loading form can never silently clear links it has not seen yet.
  const [materialRows, setMaterialRows] = useState<Array<{
    materialId: number; materialCode: string; nameEn: string; nameAr: string;
    strengthValue: string; strengthUnit: string;
  }>>(() => {
    const known = useScientificMaterialStore.getState().materials;
    return (item?.scientificMaterials ?? []).map((link) => {
      const mat = known.find((m) => m.materialId === link.materialId);
      return {
        materialId: link.materialId,
        materialCode: mat?.materialCode ?? '',
        nameEn: mat?.nameEn ?? '',
        nameAr: mat?.nameAr ?? '',
        strengthValue: link.strengthValue != null ? String(link.strengthValue) : '',
        strengthUnit: link.strengthUnit ?? '',
      };
    });
  });
  const [linksLoaded, setLinksLoaded] = useState(!item || item.scientificMaterials !== undefined);
  const [materialQuery, setMaterialQuery] = useState('');
  const [materialOptions, setMaterialOptions] = useState<ScientificMaterial[]>([]);
  const [materialError, setMaterialError] = useState<string | null>(null);
  const materialSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const materialAbort = useRef<AbortController | null>(null);
  const materialSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !item?.id) return;
    let cancelled = false;
    getItemScientificMaterials(item.id)
      .then((links) => {
        if (cancelled) return;
        setMaterialRows(links.map((link) => ({
          materialId: link.materialId,
          materialCode: link.materialCode,
          nameEn: link.nameEn,
          nameAr: link.nameAr,
          strengthValue: link.strengthValue != null ? String(link.strengthValue) : '',
          strengthUnit: link.strengthUnit ?? '',
        })));
        setLinksLoaded(true);
      })
      .catch(() => {
        // Offline: keep the locally seeded rows and allow saving them back unchanged.
        if (!cancelled) setLinksLoaded(true);
      });
    return () => { cancelled = true; };
  }, [open, item?.id]);

  function searchMaterials(query: string) {
    if (materialSearchTimer.current) clearTimeout(materialSearchTimer.current);
    materialSearchTimer.current = setTimeout(() => {
      materialAbort.current?.abort();
      const controller = new AbortController();
      materialAbort.current = controller;
      searchScientificMaterials(query, controller.signal)
        .then((rows) => setMaterialOptions(rows.filter((m) => !materialRows.some((r) => r.materialId === m.materialId))))
        .catch(() => {
          // Server unreachable (the Manufacturers dropdowns behave the same offline way):
          // fall back to the local master copy so linking still works at the till.
          if (controller.signal.aborted) return;
          const q = query.trim().toLowerCase();
          setMaterialOptions(useScientificMaterialStore.getState().materials
            .filter((m) => m.isActive !== false
              && (!q || m.nameEn.toLowerCase().includes(q) || m.nameAr.includes(q) || m.materialCode.toLowerCase().includes(q))
              && !materialRows.some((r) => r.materialId === m.materialId))
            .slice(0, 20));
        });
    }, 300);
  }

  function addMaterialRow(material: ScientificMaterial) {
    if (materialRows.some((r) => r.materialId === material.materialId)) {
      setMaterialError(tr('This material is already linked to the item.'));
      return;
    }
    setMaterialError(null);
    setMaterialRows((rows) => [...rows, {
      materialId: material.materialId, materialCode: material.materialCode,
      nameEn: material.nameEn, nameAr: material.nameAr, strengthValue: '', strengthUnit: '',
    }]);
    setMaterialQuery('');
    setMaterialOptions([]);
  }

  // Live price ladder for the pack block: the owner types the box price once and sees the strip /
  // tablet prices the POS will charge (exact division, no per-level rounding).
  const packPreview = formPack(values);
  const boxPrice = Number(values.basePrice) || 0;
  const stripPrice = packPreview ? priceForLevel(boxPrice, packPreview, 'strip') : 0;
  const tabletPrice = packPreview ? priceForLevel(boxPrice, packPreview, 'tablet') : 0;

  // Unit and Location are master-backed selects, but the values saved on the item stay the same
  // text labels the POS already displays. A legacy label with no master row stays visible as its own
  // option until the owner replaces it, so opening and saving an old item never silently edits it.
  const unitOptions = useMemo(
    () => units.filter((unit) => unit.isActive !== false).sort((a, b) => a.unitId - b.unitId),
    [units]
  );
  const locationOptions = useMemo(
    () => locations.filter((location) => location.isActive !== false).sort((a, b) => a.locationId - b.locationId),
    [locations]
  );
  // Brand is a numeric FK: an item linked to a disabled/deleted master row still shows that id as a
  // fallback option so opening and saving an old item never silently drops its brand.
  const brandOptions = useMemo(
    () => brands.filter((brand) => brand.isActive !== false).sort((a, b) => a.brandId - b.brandId),
    [brands]
  );
  // A saved UnitID is authoritative; older rows without one still fall back to text/legacy-code
  // matching so opening and re-saving them never drops the link silently.
  const selectedUnit = unitOptions.find((unit) => String(unit.unitId) === values.unitId)
    ?? unitOptions.find((unit) => matchesUnitText(unit, values.unit));
  const selectedLocation = locationOptions.find((location) => {
    const text = values.location.trim().toLowerCase();
    return location.nameEn.toLowerCase() === text || location.locationCode.toLowerCase() === text;
  });
  const selectedBrandId = values.brandId.trim();
  const selectedBrand = brandOptions.find((brand) => String(brand.brandId) === selectedBrandId);
  const brandIsLegacy = !!selectedBrandId && !selectedBrand;
  const unitSelectValue = selectedUnit ? String(selectedUnit.unitId) : values.unit;
  const locationSelectValue = selectedLocation?.nameEn ?? values.location;
  const unitIsLegacy = !selectedUnit && values.unit.trim() !== '';
  const locationIsLegacy = !selectedLocation && values.location.trim() !== '';

  function patch<K extends keyof ItemMasterFormValues>(key: K, value: ItemMasterFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  // Selecting a master row stores both the FK and its canonical label; clearing it or picking a
  // legacy free-text option keeps the text but removes the FK instead of inventing a master row.
  function selectUnit(value: string) {
    const unit = unitOptions.find((entry) => String(entry.unitId) === value);
    setValues((v) => unit
      ? { ...v, unitId: String(unit.unitId), unit: unit.nameEn }
      : { ...v, unitId: '', unit: unitIsLegacy && value === v.unit ? v.unit : value });
  }

  // Errors appear only after the first save attempt, so a fresh blank form is not covered in red
  // before anything has been entered. Save stays clickable so the message can point at the fields.
  function errorFor(key: keyof ItemMasterFormValues): string | undefined {
    return submitted ? errors[key] : undefined;
  }

  function save() {
    if (saving) return;
    setSubmitted(true);
    if (hasErrors) {
      // The form is taller than the viewport, so the first problem could be off-screen after the
      // owner clicks Save at the bottom. Once the error classes are painted, bring that field back
      // into view and focus it.
      requestAnimationFrame(() => {
        const field = document.querySelector<HTMLElement>(
          '.MuiDialog-root .Mui-error input, .MuiDialog-root .Mui-error textarea, .MuiDialog-root .Mui-error .MuiSelect-select'
        );
        field?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        field?.focus({ preventScroll: true });
      });
      return;
    }
    // `stockFactor` is non-undefined only when an unpacked item is being converted to a packed one
    // and the owner picked the unit its current shelf is counted in; the page applies it after the
    // item row has been updated (see ItemMasterPage.save).
    // A legacy numeric key resolves to the same master, but the canonical MN code is what gets
    // written from now on so offline copies converge with the SQL migration.
    const savedValues = companyNo && companyNo !== values.manufacturerNo
      ? { ...values, manufacturerNo: companyNo }
      : values;
    if (!linksLoaded) {
      setMaterialError(tr('Scientific materials are still loading.'));
      materialSectionRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const invalidStrength = materialRows.some(
      (r) => r.strengthValue.trim() !== '' && (!Number.isFinite(Number(r.strengthValue)) || Number(r.strengthValue) < 0),
    );
    if (invalidStrength) {
      setMaterialError(tr('Strength must be a number of 0 or more.'));
      materialSectionRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    onSave({
      ...formToItemInput(savedValues, itemCategories),
      scientificMaterials: materialRows.map((r, i) => ({
        materialId: r.materialId,
        strengthValue: r.strengthValue.trim() === '' ? undefined : Number(r.strengthValue),
        strengthUnit: r.strengthUnit.trim() || undefined,
        sequence: i,
      })),
    }, stockFactor > 1 ? stockFactor : undefined);
  }

  // The list is the single source of truth in the UI; row 0 is the canonical `barcode`, the rest
  // live in `barcodes`. Keeping the write in one place means adding/removing rows can never leave
  // the primary code stale.
  function updateBarcodeRow(index: number, code: string) {
    // GS1 DataMatrix scan: extract GTIN (AI 01) so the item stores a normal scannable code.
    let next = code;
    if (looksLikeGs1(code)) {
      const gtin = parseGs1(code).gtin;
      if (gtin) next = gtin;
    }
    setValues((v) => {
      const rows = [v.barcode, ...v.barcodes];
      rows[index] = next;
      const [first = '', ...rest] = rows;
      return { ...v, barcode: first, barcodes: rest };
    });
  }

  function addBarcodeRow() {
    setValues((v) => ({ ...v, barcodes: [...v.barcodes, ''] }));
  }

  function removeBarcodeRow(index: number) {
    setValues((v) => ({ ...v, barcodes: v.barcodes.filter((_, i) => i !== index - 1) }));
  }

  // Barcodes are checked WHILE they are typed, not only on Save: the moment a code already printed
  // on another item is entered, that row turns red and names its owner. Two codes can never point
  // at the same product, and one item cannot repeat a code in its own list either.
  const barcodeRows = [values.barcode, ...values.barcodes];
  const codeCount = barcodeRows.filter((code) => code.trim() !== '').length;
  // The form's category, not the saved item's, decides whether a shared code is allowed: switching
  // an item into a cosmetic category is exactly what unlocks the duplicate.
  const parsedCategoryId = Number(values.categoryId);
  const incomingCategory = {
    category: values.category,
    categoryId: Number.isInteger(parsedCategoryId) && parsedCategoryId > 0 ? parsedCategoryId : undefined,
  };
  function barcodeRowIssue(index: number): string | undefined {
    const code = barcodeRows[index]?.trim() ?? '';
    if (!code) return undefined;
    const conflict = codeConflictMessage(items, code, item?.id, incomingCategory, index === 0);
    if (conflict) return conflict;
    const repeats = barcodeRows.filter((row) => row.trim().toLowerCase() === code.toLowerCase()).length;
    return repeats > 1 ? 'This code is already listed above for this item.' : undefined;
  }
  function sharedCosmeticOwner(index: number) {
    const code = barcodeRows[index]?.trim() ?? '';
    if (!code) return undefined;
    return sharedCosmeticBarcodeOwner(items, code, item?.id, incomingCategory);
  }

  const totals = item ? itemMovementTotals(item, batches, receivingLog, saleLines) : null;
  const vendorMissing = !!values.vendorNo && !vendors.some((v) => v.vendorNo === values.vendorNo);
  const companyNo = resolveCompanyNo(manufacturers, values.manufacturerNo);
  const manufacturerMissing = !!values.manufacturerNo && !companyNo;
  const manufacturerIsLegacy = !!companyNo && companyNo !== values.manufacturerNo;

  // Giving a pack ladder to an item that already has shelf stock: that stock was counted in the
  // item's old unit, while a packed item is counted in tablets. The owner confirms the old unit here
  // so the batches can be converted (qty x factor, prices / factor) instead of being silently read
  // as tablets - e.g. 138 strips must become 2,760 tablets, not 138 tablets.
  const onHandBefore = totals?.onHandQty ?? 0;
  const canConvertStock = !!item && !item.pack && !!packPreview && onHandBefore > 0;
  const stockFactor =
    canConvertStock && packPreview && values.stockUnit ? tabletsPerUnit(packPreview, values.stockUnit) : 1;
  const convertedQty = Math.round(onHandBefore * stockFactor);
  // Pack-aware limit wording is only honest once the item already counts stock in tablets. During
  // the one-off conversion the numbers on screen are still in the OLD unit, so the plain wording is
  // kept and the conversion warning explains that reorder/max will read as tablets after saving.
  const showPackLimits = !!packPreview && !canConvertStock;
  const movementUnit = showPackLimits ? 'tablets' : 'units';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      fullWidth
      maxWidth="md"
      fullScreen={fullScreen}
      slotProps={{ paper: { sx: { maxHeight: fullScreen ? '100%' : '92vh' } } }}
    >
      <DialogTitle
        component="div"
        sx={{
          position: 'relative',
          pr: 7,
          py: 2,
          borderBottom: '1px solid',
          borderColor: 'divider',
          bgcolor: '#f8fafc',
        }}
      >
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Box
            sx={(t) => ({
              width: 42,
              height: 42,
              flexShrink: 0,
              borderRadius: 2,
              display: 'grid',
              placeItems: 'center',
              bgcolor: alpha(t.palette.primary.main, 0.1),
              color: 'primary.main',
            })}
          >
            <WarehouseOutlinedIcon />
          </Box>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="h6" noWrap sx={{ lineHeight: 1.2 }}>
              {item ? tr("Edit item") : tr("New item")}
            </Typography>
            <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
              {item
                ? `${item.nameEn} · ${itemNumberOf(item) ?? item.id} · ${codeCount} code${codeCount === 1 ? '' : 's'}`
                : tr("Item master · item number is assigned on save")}
            </Typography>
          </Box>
          {item ? (
            <Chip
              size="small"
              label={values.isActive ? tr("Active") : tr("Discontinued")}
              color={values.isActive ? 'success' : 'default'}
              variant={values.isActive ? 'outlined' : 'filled'}
              sx={{ flexShrink: 0 }}
            />
          ) : (
            <Chip size="small" label={tr('New')} variant="outlined" sx={{ flexShrink: 0 }} />
          )}
        </Stack>
        <IconButton
          aria-label={tr('Close')}
          onClick={onClose}
          size="small"
          sx={{ position: 'absolute', insetInlineEnd: 12, top: 12 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ bgcolor: 'background.default', px: { xs: 2, sm: 3 }, py: 2.5 }}>
        <Stack spacing={2}>
          {error && <Alert severity="error" onClose={onClose}>{error}</Alert>}

          <Section
            icon={<QrCode2RoundedIcon />}
            title={tr('Identification')}
            caption="Every code this pack prints — scanning any of them finds the item"
          >
            <Stack spacing={1.25}>
              {barcodeRows.map((code, index) => {
                const issue = barcodeRowIssue(index);
                const formError = errorFor(index === 0 ? 'barcode' : 'barcodes');
                const helper =
                  issue ??
                  formError ??
                  (index === 0
                    ? code.trim() === ''
                      ? tr("Main scannable code — usually the box barcode")
                      : isValidBarcode(code)
                        ? sharedCosmeticOwner(index)
                          ? tr('Shared cosmetic barcode — duplicates are allowed for cosmetics.')
                          : tr("Available — no other item uses this code.")
                        : tr("Use 4-32 letters, digits, dots, dashes, @ or underscores.")
                    : undefined);
                return (
                  <TextField
                    key={index}
                    label={index === 0 ? tr("Barcode / GTIN 1 (main)") : `${tr("Barcode / GTIN ")}${index + 1}`}
                    value={code}
                    onChange={(e) => updateBarcodeRow(index, e.target.value)}
                    error={!!issue || !!formError}
                    helperText={helper}
                    size="small"
                    fullWidth
                    autoFocus={index === 0}
                    required={index === 0}
                    slotProps={{
                      input: {
                        endAdornment: (
                          <InputAdornment position="end">
                            {index === 0 ? (
                              <Chip size="small" label={tr('Main')} variant="outlined" sx={{ height: 22, fontSize: 11 }} />
                            ) : (
                              <IconButton
                                size="small"
                                edge="end"
                                onClick={() => removeBarcodeRow(index)}
                                title={tr('Remove barcode')}
                                aria-label={`Remove barcode ${index + 1}`}
                              >
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            )}
                          </InputAdornment>
                        ),
                      },
                    }}
                  />
                );
              })}
              <Box>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<AddIcon />}
                  onClick={addBarcodeRow}
                  sx={{
                    borderStyle: 'dashed',
                    borderColor: 'divider',
                    color: 'text.secondary',
                    '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
                  }}
                >
                  <T>Add another barcode / GTIN</T>
                </Button>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
                  <T>Barcode and GTIN are the same key here, so one item can carry as many codes as its
                  pack prints — box, strip, carton or old packaging.</T>
                </Typography>
              </Box>
            </Stack>

            <Box sx={{ ...PAIR_GRID, mt: 2 }}>
              <TextField
                label={tr('Item Code')}
                value={item?.itemCode ?? 'Assigned on save'}
                size="small"
                disabled
                helperText={item ? 'ITM-001-style code — not editable' : 'Created automatically when you save'}
                fullWidth
              />
              <TextField
                label={tr('Item No')}
                value={item ? (itemNumberOf(item) ?? '—') : 'Assigned on save'}
                size="small"
                disabled
                helperText={item ? 'System number — not editable' : 'Created automatically when you save'}
                fullWidth
              />
              <TextField
                label={tr('Registration No')}
                value={values.registrationNo}
                onChange={(e) => patch('registrationNo', e.target.value)}
                error={!!errorFor('registrationNo')}
                helperText={errorFor('registrationNo') ?? 'SFDA / drug registration number'}
                size="small"
                fullWidth
              />
              <TextField
                label={tr('Customs No')}
                value={values.customsNo}
                onChange={(e) => patch('customsNo', e.target.value)}
                error={!!errorFor('customsNo')}
                helperText={errorFor('customsNo') ?? 'Customs tariff number'}
                size="small"
                fullWidth
              />
            </Box>
          </Section>

          <Section
            icon={<BadgeOutlinedIcon />}
            title={tr('Names')}
            caption="Shown on receipts, the POS search and every printed document"
          >
            <Box sx={PAIR_GRID}>
              <TextField
                label={tr('Name (English)')}
                value={values.nameEn}
                onChange={(e) => patch('nameEn', e.target.value)}
                error={!!errorFor('nameEn')}
                helperText={errorFor('nameEn')}
                size="small"
                fullWidth
                required
              />
              <TextField
                label={tr('Name (Arabic - عربي)')}
                value={values.nameAr}
                onChange={(e) => patch('nameAr', e.target.value)}
                size="small"
                helperText={tr('Optional, but shown on receipts and the POS search')}
                fullWidth
                slotProps={{ htmlInput: { dir: 'rtl', style: { textAlign: 'right' } } }}
              />
            </Box>
          </Section>

          <Box ref={materialSectionRef}>
            <Section
              icon={<ScienceOutlinedIcon />}
              title={tr('Scientific Materials / المواد العلمية')}
              caption="Active ingredients in this item, each with its own strength"
            >
              <Stack spacing={1.5}>
                {materialError && <Alert severity="error">{materialError}</Alert>}
                <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                  <Autocomplete
                    size="small"
                    sx={{ flex: 1 }}
                    onOpen={() => {
                      if (materialOptions.length === 0) {
                        const q = materialQuery.trim().toLowerCase();
                        setMaterialOptions(useScientificMaterialStore.getState().materials
                          .filter((m) => m.isActive !== false
                            && (!q || m.nameEn.toLowerCase().includes(q) || m.nameAr.includes(q) || m.materialCode.toLowerCase().includes(q))
                            && !materialRows.some((r) => r.materialId === m.materialId))
                          .slice(0, 20));
                      }
                    }}
                    options={materialOptions}
                    value={null}
                    inputValue={materialQuery}
                    getOptionLabel={(m) => `${m.nameEn} · ${m.nameAr} (${m.materialCode})`}
                    onInputChange={(_e, value, reason) => {
                      setMaterialQuery(value);
                      if (reason === 'input') searchMaterials(value);
                    }}
                    onChange={(_e, selected) => { if (selected) addMaterialRow(selected); }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label={tr('Search by English or Arabic name or code')}
                        placeholder={tr('e.g. Amoxicillin')}
                        fullWidth
                      />
                    )}
                  />
                  <IconButton size="small" color="primary" aria-label={tr('Add scientific material')} onClick={() => openQuickAdd('material')} sx={{ mt: 0.5 }}>
                    <AddIcon fontSize="small" />
                  </IconButton>
                </Stack>
                {materialRows.map((row, index) => (
                  <Stack key={row.materialId} direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
                    <Box sx={{ flex: '1 1 220px', minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>{row.nameEn || `#${row.materialId}`}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {row.materialCode} {row.nameAr ? `· ${row.nameAr}` : ''}
                      </Typography>
                    </Box>
                    <TextField
                      label={tr('Strength')}
                      type="number"
                      size="small"
                      value={row.strengthValue}
                      onChange={(e) => setMaterialRows((rows) => rows.map((r, i) => i === index ? { ...r, strengthValue: e.target.value } : r))}
                      slotProps={{ htmlInput: { min: 0, step: 'any', 'aria-label': 'Strength value' } }}
                      sx={{ width: 130 }}
                    />
                    <TextField
                      label={tr('Unit')}
                      size="small"
                      slotProps={{ htmlInput: { 'aria-label': 'Strength unit' } }}
                      value={row.strengthUnit}
                      onChange={(e) => setMaterialRows((rows) => rows.map((r, i) => i === index ? { ...r, strengthUnit: e.target.value } : r))}
                      placeholder="mg"
                      sx={{ width: 100 }}
                    />
                    <IconButton
                      size="small"
                      aria-label={`${tr('Remove')} ${row.nameEn}`}
                      onClick={() => setMaterialRows((rows) => rows.filter((_, i) => i !== index))}
                    >
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </Stack>
                ))}
                {materialRows.length === 0 && (
                  <Typography variant="caption" color="text.secondary">
                    <T>No scientific materials linked yet.</T>
                  </Typography>
                )}
              </Stack>
            </Section>
          </Box>

          <Section
            icon={<CategoryOutlinedIcon />}
            title={tr('Classification & ordering')}
            caption="How the item is grouped, stored and sourced"
          >
            <Box sx={FIELD_GRID}>
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                <FormControl size="small" fullWidth>
                  <InputLabel id="item-category-master-label">{tr('CategoryID')}</InputLabel>
                  <Select
                    labelId="item-category-master-label"
                    label={tr('CategoryID')}
                    value={values.categoryId}
                    onChange={(e) => {
                      const categoryId = String(e.target.value ?? '');
                      const selected = itemCategories.find((c) => String(c.categoryId) === categoryId);
                      setValues((v) => ({
                        ...v,
                        categoryId,
                        // Keep the legacy label in sync so POS/cost-center rules see the master name.
                        category: selected ? itemCategoryLabel(selected) : v.category,
                      }));
                    }}
                  >
                    <MenuItem value=""><em>{tr('Not linked')}</em></MenuItem>
                    {activeItemCategories(itemCategories).map((category) => (
                      <MenuItem key={category.categoryId} value={String(category.categoryId)}>
                        #{category.categoryId} · {itemCategoryOptionLabel(category)}
                      </MenuItem>
                    ))}
                  </Select>
                  <FormHelperText>{tr('Linked to dbo.Categories')}</FormHelperText>
                </FormControl>
                <IconButton size="small" color="primary" aria-label={tr('Add category')} onClick={() => openQuickAdd('category')} sx={{ mt: 0.5 }}>
                  <AddIcon fontSize="small" />
                </IconButton>
              </Stack>
              <TextField
                label={tr('Category')}
                value={values.category}
                onChange={(e) => patch('category', e.target.value)}
                size="small"
                helperText={values.categoryId
                  ? tr('Filled from Categories; clear the link to edit manually')
                  : tr('e.g. Analgesics, Antibiotics')}
                fullWidth
                slotProps={{ htmlInput: { readOnly: !!values.categoryId } }}
              />
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                <FormControl size="small" fullWidth>
                  <InputLabel id="item-brand-master-label">{tr('Brand')}</InputLabel>
                  <Select
                    labelId="item-brand-master-label"
                    label={tr('Brand')}
                    value={
                      selectedBrand
                        ? String(selectedBrand.brandId)
                        : brandIsLegacy ? selectedBrandId : ''
                    }
                    onChange={(e) => patch('brandId', String(e.target.value ?? ''))}
                  >
                    <MenuItem value=""><em><T>None</T></em></MenuItem>
                    {brandIsLegacy && (
                      <MenuItem value={selectedBrandId}>
                        #{selectedBrandId} · <T>not in Brands master</T>
                      </MenuItem>
                    )}
                    {brandOptions.map((brand) => (
                      <MenuItem key={brand.brandId} value={String(brand.brandId)}>
                        {brand.nameEn} · {brand.nameAr}
                      </MenuItem>
                    ))}
                  </Select>
                  <FormHelperText>{tr('Linked to dbo.BrandMaster')}</FormHelperText>
                </FormControl>
                <IconButton size="small" color="primary" aria-label={tr('Add brand')} onClick={() => openQuickAdd('brand')} sx={{ mt: 0.5 }}>
                  <AddIcon fontSize="small" />
                </IconButton>
              </Stack>
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                <FormControl size="small" fullWidth>
                  <InputLabel id="item-unit-master-label">{tr('Unit')}</InputLabel>
                  <Select
                    labelId="item-unit-master-label"
                    label={tr('Unit')}
                    value={unitSelectValue}
                    onChange={(e) => selectUnit(String(e.target.value ?? ''))}
                  >
                    <MenuItem value=""><em><T>None</T></em></MenuItem>
                    {unitIsLegacy && (
                      <MenuItem value={values.unit}>
                        {values.unit} · <T>not in Units master</T>
                      </MenuItem>
                    )}
                    {unitOptions.map((unit) => (
                      <MenuItem key={unit.unitId} value={String(unit.unitId)}>
                        {unit.nameEn}
                      </MenuItem>
                    ))}
                  </Select>
                  <FormHelperText>{tr('Linked to dbo.Units')}</FormHelperText>
                </FormControl>
                <IconButton size="small" color="primary" aria-label={tr('Add unit')} onClick={() => openQuickAdd('unit')} sx={{ mt: 0.5 }}>
                  <AddIcon fontSize="small" />
                </IconButton>
              </Stack>
              <TextField
                label={tr('Carton Qty')}
                type="number"
                value={values.cartonQty}
                onChange={(e) => patch('cartonQty', e.target.value)}
                error={!!errorFor('cartonQty')}
                helperText={errorFor('cartonQty') ?? 'Units per carton'}
                size="small"
                slotProps={{ htmlInput: { min: 1, step: '1' } }}
                fullWidth
              />
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                <FormControl fullWidth size="small">
                  <InputLabel id="item-manufacturer-label"><T>Manufacturer / company</T></InputLabel>
                  <Select
                    labelId="item-manufacturer-label"
                    label={tr('Manufacturer / company')}
                    value={values.manufacturerNo}
                    onChange={(e) => patch('manufacturerNo', e.target.value)}
                  >
                    <MenuItem value="">
                      <em><T>None</T></em>
                    </MenuItem>
                    {(manufacturerMissing || manufacturerIsLegacy) && (
                      <MenuItem value={values.manufacturerNo}>
                        {values.manufacturerNo} —{' '}
                        {companyNo
                          ? `${manufacturerDisplayName(manufacturers, values.manufacturerNo)} (legacy)`
                          : tr('(not in company master)')}
                      </MenuItem>
                    )}
                    {[...manufacturers]
                      .sort((a, b) => a.companyNo.localeCompare(b.companyNo))
                      .map((m) => (
                        <MenuItem key={m.id} value={m.companyNo}>
                          {m.companyNo} — {m.nameEn}
                          {m.isActive === false ? tr("(inactive)") : ''}
                        </MenuItem>
                      ))}
                  </Select>
                  <FormHelperText error={!!errorFor('manufacturerNo')}>
                    {errorFor('manufacturerNo') ??
                      (manufacturerMissing
                        ? tr("This code is not in the company master.")
                        : tr("Picked from Companies (Manufacturers) — كود الشركة"))}
                  </FormHelperText>
                </FormControl>
                <IconButton size="small" color="primary" aria-label={tr('Add manufacturer')} onClick={() => openQuickAdd('manufacturer')} sx={{ mt: 0.5 }}>
                  <AddIcon fontSize="small" />
                </IconButton>
              </Stack>
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                <FormControl fullWidth size="small">
                  <InputLabel id="item-vendor-label"><T>Preferred vendor</T></InputLabel>
                  <Select
                    labelId="item-vendor-label"
                    label={tr('Preferred vendor')}
                    value={values.vendorNo}
                    onChange={(e) => patch('vendorNo', e.target.value)}
                  >
                    <MenuItem value="">
                      <em><T>None</T></em>
                    </MenuItem>
                    {vendorMissing && (
                      <MenuItem value={values.vendorNo}>{values.vendorNo} <T>(not in vendor master)</T></MenuItem>
                    )}
                    {vendors.map((v) => (
                      <MenuItem key={v.id} value={v.vendorNo}>
                        {v.nameEn}
                        {v.isActive === false ? tr("(inactive)") : ''}
                      </MenuItem>
                    ))}
                  </Select>
                  <FormHelperText error={!!errorFor('vendorNo')}>
                    {errorFor('vendorNo') ??
                      (vendorMissing
                        ? tr("This number is not in the vendor master.")
                        : tr("Picked from Vendors — رقم المورد"))}
                  </FormHelperText>
                </FormControl>
                <IconButton size="small" color="primary" aria-label={tr('Add vendor')} onClick={() => openQuickAdd('vendor')} sx={{ mt: 0.5 }}>
                  <AddIcon fontSize="small" />
                </IconButton>
              </Stack>
              <Stack direction="row" spacing={0.5} sx={{ alignItems: 'flex-start' }}>
                <FormControl size="small" fullWidth>
                  <InputLabel id="item-location-master-label">{tr('Location')}</InputLabel>
                  <Select
                    labelId="item-location-master-label"
                    label={tr('Location')}
                    value={locationSelectValue}
                    onChange={(e) => patch('location', String(e.target.value ?? ''))}
                  >
                    <MenuItem value=""><em><T>None</T></em></MenuItem>
                    {locationIsLegacy && (
                      <MenuItem value={values.location}>
                        {values.location} · <T>not in Locations master</T>
                      </MenuItem>
                    )}
                    {locationOptions.map((location) => (
                      <MenuItem key={location.locationId} value={location.nameEn}>{location.nameEn}</MenuItem>
                    ))}
                  </Select>
                  <FormHelperText>{tr('Linked to dbo.Locations')}</FormHelperText>
                </FormControl>
                <IconButton size="small" color="primary" aria-label={tr('Add location')} onClick={() => openQuickAdd('location')} sx={{ mt: 0.5 }}>
                  <AddIcon fontSize="small" />
                </IconButton>
              </Stack>
            </Box>
          </Section>

          <Section
            icon={<LayersOutlinedIcon />}
            title={tr('Pack ladder (optional)')}
            caption="Leave blank for a product sold as one unit — fill it and stock is counted in tablets"
            action={
              packPreview ? (
                <Chip size="small" color="primary" variant="outlined" label={tr('Multi-level')} />
              ) : undefined
            }
          >
            <Box sx={FIELD_GRID}>
              <TextField
                label={tr('Boxes per carton (optional)')}
                type="number"
                value={values.packCarton}
                onChange={(e) => patch('packCarton', e.target.value)}
                error={!!errorFor('packCarton')}
                helperText={errorFor('packCarton') ?? 'Blank = no carton level'}
                size="small"
                slotProps={{ htmlInput: { min: 1, step: '1' } }}
                fullWidth
              />
              <TextField
                label={tr('Strips per box')}
                type="number"
                value={values.packBox}
                onChange={(e) => patch('packBox', e.target.value)}
                error={!!errorFor('packBox')}
                helperText={errorFor('packBox') ?? 'e.g. 3'}
                size="small"
                slotProps={{ htmlInput: { min: 1, step: '1' } }}
                fullWidth
              />
              <TextField
                label={tr('Tablets per strip')}
                type="number"
                value={values.packStrip}
                onChange={(e) => patch('packStrip', e.target.value)}
                error={!!errorFor('packStrip')}
                helperText={errorFor('packStrip') ?? 'e.g. 4'}
                size="small"
                slotProps={{ htmlInput: { min: 1, step: '1' } }}
                fullWidth
              />
            </Box>

            {packPreview && (
              <Box
                sx={(t) => ({
                  mt: 2,
                  p: 1.5,
                  borderRadius: 2,
                  border: '1px dashed',
                  borderColor: 'divider',
                  bgcolor: alpha(t.palette.primary.main, 0.03),
                })}
              >
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={0.5}
                  sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}
                >
                  <Typography variant="caption" color="text.secondary">
                    {describePack(packPreview)}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    <T>Prices VAT-exclusive, split exactly from the box price</T>
                  </Typography>
                </Stack>
                <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', mt: 1 }}>
                  <LadderTile label={tr('Box')} price={boxPrice} hint="base price" highlight />
                  <LadderTile label={tr('Strip')} price={stripPrice} hint={`${packPreview.boxSize} per box`} />
                  <LadderTile label={tr('Tablet')} price={tabletPrice} hint={`${packPreview.stripSize} per strip`} />
                </Box>
              </Box>
            )}

            {canConvertStock && (
              <Alert severity="warning" icon={false} sx={{ mt: 2 }}>
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  spacing={1.5}
                  sx={{ alignItems: { sm: 'center' } }}
                >
                  <FormControl size="small" sx={{ minWidth: 210 }}>
                    <InputLabel id="item-stock-unit-label"><T>Current stock is counted in</T></InputLabel>
                    <Select
                      labelId="item-stock-unit-label"
                      label={tr('Current stock is counted in')}
                      value={values.stockUnit}
                      onChange={(e) => patch('stockUnit', e.target.value as ItemMasterFormValues['stockUnit'])}
                    >
                      <MenuItem value="">
                        <em><T>Don&apos;t convert</T></em>
                      </MenuItem>
                      {PACK_LEVELS.map((level) => (
                        <MenuItem key={level} value={level}>
                          {PACK_LEVEL_LABEL_PLURAL[level]}
                        </MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                  <Typography variant="caption">
                    {values.stockUnit === '' ? (
                      <>
                        {onHandBefore} <T>on-hand unit</T>{onHandBefore === 1 ? '' : 's'} <T>are currently counted in
                        the old unit. Pick it here or they will simply be read as tablets.</T>
                      </>
                    ) : stockFactor <= 1 ? (
                      <><T>On hand is already</T> {onHandBefore} <T>tablets — nothing to convert.</T></>
                    ) : (
                      <>
                        <strong>
                          {onHandBefore} {PACK_LEVEL_LABEL_PLURAL[values.stockUnit].toLowerCase()}
                        </strong>{' '}
                        × {stockFactor} = <strong>{convertedQty.toLocaleString()} <T>tablets</T></strong> <T>on save.
                        Batch cost is divided by</T> {stockFactor}<T>, so the stock value does not change.
                        Reorder / max levels are</T> <strong><T>not</T></strong> <T>rescaled — they will read as tablets.</T>
                      </>
                    )}
                  </Typography>
                </Stack>
              </Alert>
            )}
          </Section>

          <Section
            icon={<SellOutlinedIcon />}
            title={tr('Pricing & tax')}
            caption="The price is VAT-exclusive; with a pack ladder it is the price of one box"
          >
            <Box sx={FIELD_GRID}>
              <TextField
                label={packPreview ? 'Box Sale Price' : 'Sale Price'}
                type="number"
                value={values.basePrice}
                onChange={(e) => patch('basePrice', e.target.value)}
                error={!!errorFor('basePrice')}
                helperText={
                  errorFor('basePrice') ??
                  (packPreview ? 'VAT-exclusive price per box' : 'VAT-exclusive price per unit')
                }
                size="small"
                required
                slotProps={{
                  htmlInput: { min: 0, step: 'any' },
                  input: { endAdornment: <InputAdornment position="end"><T>SAR</T></InputAdornment> },
                }}
                fullWidth
              />
              <TextField
                label={tr('Cost Price')}
                type="number"
                value={values.costPrice}
                onChange={(e) => patch('costPrice', e.target.value)}
                error={!!errorFor('costPrice')}
                helperText={errorFor('costPrice') ?? tr('Optional — VAT-exclusive cost per unit')}
                size="small"
                slotProps={{
                  htmlInput: { min: 0, step: 'any' },
                  input: { endAdornment: <InputAdornment position="end"><T>SAR</T></InputAdornment> },
                }}
                fullWidth
              />
              <FormControl fullWidth size="small">
                <InputLabel id="item-vat-label"><T>VAT rate</T></InputLabel>
                <Select
                  labelId="item-vat-label"
                  label={tr('VAT rate')}
                  value={values.vatRate}
                  onChange={(e) => patch('vatRate', e.target.value)}
                >
                  {ITEM_VAT_RATES.map((rate) => (
                    <MenuItem key={rate} value={String(rate)}>
                      {rate === 0 ? '0% — zero-rated (medicines)' : `${Math.round(rate * 100)}${tr("% — standard-rated")}`}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl fullWidth size="small">
                <InputLabel id="item-controlled-label"><T>Controlled substance</T></InputLabel>
                <Select
                  labelId="item-controlled-label"
                  label={tr('Controlled substance')}
                  value={values.controlledStatus}
                  onChange={(e) => patch('controlledStatus', e.target.value as ItemMasterFormValues['controlledStatus'])}
                >
                  <MenuItem value="">
                    <em><T>None</T></em>
                  </MenuItem>
                  {CONTROLLED_STATUS_OPTIONS.map((s) => (
                    <MenuItem key={s} value={s}>{tr(CONTROLLED_STATUS_LABEL[s])}</MenuItem>
                  ))}
                </Select>
              </FormControl>
            </Box>
          </Section>

          <Section
            icon={<MedicationOutlinedIcon />}
            title={tr('Dosage instructions (optional)')}
            caption="Reusable bilingual directions the pharmacist can choose per sale line"
            action={
              values.dosageIds.length > 0 ? (
                <Chip size="small" color="primary" variant="outlined" label={`${values.dosageIds.length} linked`} />
              ) : undefined
            }
          >
            <DosageLinkEditor
              dosageIds={values.dosageIds}
              defaultDosageId={values.defaultDosageId}
              onChange={(dosageIds, defaultDosageId) =>
                setValues((v) => ({ ...v, dosageIds, defaultDosageId }))
              }
            />
          </Section>

          <Section
            icon={<MedicationOutlinedIcon />}
            title={tr('Regulatory & handling flags')}
            caption="Independent switches from dbo.items — nothing here is inferred from another field"
          >
            <Box
              sx={{
                display: 'grid',
                gap: 1.25,
                gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
              }}
            >
              <FlagSwitch
                label={tr('Requires prescription')}
                hint={tr('Prescription details are required at the till')}
                checked={values.requiresPrescription}
                onChange={(checked) => patch('requiresPrescription', checked)}
              />
              <FlagSwitch
                label={tr('Controlled drug')}
                hint={tr('Schedule or psychotropic medicine')}
                checked={values.isControlledDrug}
                onChange={(checked) => patch('isControlledDrug', checked)}
              />
              <FlagSwitch
                label={tr('Taxable')}
                hint={tr('Standard-rated line — the VAT rate below decides the amount')}
                checked={values.isTaxable}
                onChange={(checked) => patch('isTaxable', checked)}
              />
              <FlagSwitch
                label={tr('Temperature sensitive')}
                hint={tr('Needs cold-chain storage and handling')}
                checked={values.isTemperatureSensitive}
                onChange={(checked) => patch('isTemperatureSensitive', checked)}
              />
              <FlagSwitch
                label={tr('Requires serial number')}
                hint={tr('Each pack is reported to SFDA / RSD')}
                checked={values.requiresSerialNumber}
                onChange={(checked) => patch('requiresSerialNumber', checked)}
              />
              <FlagSwitch
                label={tr('Narcotic')}
                hint={tr('Narcotic schedule — keep in the controlled register')}
                checked={values.isNarcotic}
                onChange={(checked) => patch('isNarcotic', checked)}
              />
            </Box>
          </Section>

          <Section
            icon={<Inventory2OutlinedIcon />}
            title={tr('Stock control')}
            caption={
              showPackLimits
                ? 'Limits are stored in tablets — the helper under each field shows the pack meaning'
                : 'Limits and availability'
            }
          >
            <Box sx={FIELD_GRID}>
              <TextField
                label={tr('Balance (on hand)')}
                value={totals ? String(totals.onHandQty) : '0'}
                size="small"
                disabled
                helperText={
                  totals && showPackLimits && packPreview
                    ? `Derived from batches — ${formatPackBreakdown(packPreview, totals.onHandQty)}`
                    : 'Derived from batches'
                }
                fullWidth
              />
              <TextField
                label={tr('Order limit (reorder level)')}
                type="number"
                value={values.reorderLevel}
                onChange={(e) => patch('reorderLevel', e.target.value)}
                error={!!errorFor('reorderLevel')}
                helperText={
                  errorFor('reorderLevel') ??
                  (showPackLimits && packPreview
                    ? Number(values.reorderLevel) === 0
                      ? 'Counted in tablets — 0 means no reorder warning'
                      : `Counted in tablets — ${Number(values.reorderLevel)} = ${formatPackBreakdown(
                          packPreview,
                          Number(values.reorderLevel)
                        )}`
                    : 'Reorder when stock falls to this level')
                }
                size="small"
                required
                slotProps={{ htmlInput: { min: 0, step: '1' } }}
                fullWidth
              />
              <TextField
                label={tr('Max limit (optional)')}
                type="number"
                value={values.maxLevel}
                onChange={(e) => patch('maxLevel', e.target.value)}
                error={!!errorFor('maxLevel')}
                helperText={
                  errorFor('maxLevel') ??
                  (showPackLimits && packPreview
                    ? values.maxLevel.trim() === ''
                      ? 'Maximum stock level — counted in tablets'
                      : Number(values.maxLevel) === 0
                        ? 'Counted in tablets — 0 means no maximum'
                        : `Counted in tablets — ${Number(values.maxLevel)} = ${formatPackBreakdown(
                            packPreview,
                            Number(values.maxLevel)
                          )}`
                    : 'Maximum stock level')
                }
                size="small"
                slotProps={{ htmlInput: { min: 0, step: '1' } }}
                fullWidth
              />
            </Box>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 2 }}>
              <Paper
                variant="outlined"
                sx={{ flex: 1, px: 1.75, py: 1.25, borderRadius: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}><T>Batch / expiry tracking</T></Typography>
                  <Typography variant="caption" color="text.secondary">
                    <T>Required for pharmacy stock</T>
                  </Typography>
                </Box>
                <Switch
                  checked={values.requiresBatchTracking}
                  onChange={(e) => patch('requiresBatchTracking', e.target.checked)}
                  slotProps={{ input: { 'aria-label': 'Track batch / expiry' } }}
                />
              </Paper>
              <Paper
                variant="outlined"
                sx={{ flex: 1, px: 1.75, py: 1.25, borderRadius: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}><T>Has expiry date</T></Typography>
                  <Typography variant="caption" color="text.secondary">
                    {values.hasExpiry
                      ? tr("Receiving asks for the batch expiry")
                      : tr("No expiry — stock is received with a blank date")}
                  </Typography>
                </Box>
                <Switch
                  checked={values.hasExpiry}
                  onChange={(e) => patch('hasExpiry', e.target.checked)}
                  slotProps={{ input: { 'aria-label': 'Has expiry date' } }}
                />
              </Paper>
              <Paper
                variant="outlined"
                sx={{ flex: 1, px: 1.75, py: 1.25, borderRadius: 2, display: 'flex', alignItems: 'center', gap: 1.5 }}
              >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                    {values.isActive ? tr("Active for sale") : tr("Discontinued")}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {values.isActive ? tr("Visible in POS and purchasing") : tr("Sells remaining stock only, never reordered")}
                  </Typography>
                </Box>
                <Switch
                  checked={values.isActive}
                  onChange={(e) => patch('isActive', e.target.checked)}
                  slotProps={{ input: { 'aria-label': 'Active' } }}
                />
              </Paper>
            </Stack>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
              <T>Delete is only offered once nothing is left on hand.</T>
            </Typography>
          </Section>

          {totals && (
            <Section
              icon={<InsightsOutlinedIcon />}
              title={tr('Movement totals')}
              caption="Read-only — always derived from batches and posted movements"
            >
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)' },
                  gap: 1.25,
                }}
              >
                <Stat label={tr('Total purchased')} value={`${formatQty(totals.purchasedQty)} ${movementUnit}`} hint={`incl. ${formatQty(totals.bonusReceivedQty)} bonus`} />
                <Stat label={tr('Total sold')} value={`${formatQty(totals.soldQty)} ${movementUnit}`} />
                <Stat label={tr('Sales returns')} value={`${formatQty(totals.salesReturnQty)} ${movementUnit}`} />
                <Stat label={tr('Stock cost value')} value={`SAR ${formatMoney(totals.stockCostValue)}`} />
                <Stat label={tr('Stock retail value')} value={`SAR ${formatMoney(totals.stockRetailValue)}`} />
                <Stat
                  label={tr('On hand')}
                  value={`${formatQty(totals.onHandQty)} ${movementUnit}`}
                  hint={
                    showPackLimits && packPreview
                      ? formatPackBreakdown(packPreview, totals.onHandQty)
                      : undefined
                  }
                />
              </Box>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.25 }}>
                <T>Purchase returns, reserved quantities and on-order quantities are not tracked by this
                app yet, so they are omitted rather than shown as a misleading zero.</T>
              </Typography>
            </Section>
          )}
        </Stack>
      </DialogContent>

      <DialogActions
        sx={{
          px: { xs: 2, sm: 3 },
          py: 1.75,
          gap: 1,
          borderTop: '1px solid',
          borderColor: 'divider',
          bgcolor: 'background.paper',
        }}
      >
        <Box sx={{ mr: 'auto', minWidth: 0, display: { xs: 'none', sm: 'block' } }}>
          {submitted && hasErrors ? (
            <Typography variant="caption" color="error" sx={{ fontWeight: 600 }}>
              <T>Fix the highlighted field</T>{errorCount === 1 ? '' : 's'} <T>before saving.</T>
            </Typography>
          ) : (
            <Typography variant="caption" color="text.secondary">
              <T>Fields marked * are required</T>
            </Typography>
          )}
        </Box>
        {item && onPrintLabels && (
          <Button
            variant="outlined"
            color="secondary"
            startIcon={<QrCode2OutlinedIcon />}
            disabled={saving}
            onClick={() => onPrintLabels(item)}
            sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
          >
            <T>Barcode labels</T>
          </Button>
        )}
        <Button onClick={onClose} color="inherit" disabled={saving} sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
          <T>Cancel</T>
        </Button>
        <Button
          variant="contained"
          onClick={save}
          disabled={saving}
          startIcon={saving ? <CircularProgress size={16} color="inherit" /> : <SaveOutlinedIcon />}
          sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
        >
          {saving ? tr('Saving…') : item ? tr("Save Changes") : tr("Create Item")}
        </Button>
      </DialogActions>

      <VendorFormDialog
        open={vendorDialogOpen}
        vendor={null}
        vendors={vendors}
        onSave={(input) => {
          const vendor = addVendor(input);
          patch('vendorNo', vendor.vendorNo);
          setVendorDialogOpen(false);
        }}
        onClose={() => setVendorDialogOpen(false)}
      />

      <ManufacturerFormDialog
        open={manufacturerDialogOpen}
        manufacturer={null}
        manufacturers={manufacturers}
        onSave={(input) => {
          const created = addManufacturer(input);
          patch('manufacturerNo', created.companyNo);
          setManufacturerDialogOpen(false);
        }}
        onClose={() => setManufacturerDialogOpen(false)}
      />

      <Dialog open={!!quickKind} onClose={() => !quickSaving && setQuickKind(null)} maxWidth="xs" fullWidth>
        <DialogTitle>
          {quickKind === 'category' ? tr('Add Category')
            : quickKind === 'unit' ? tr('Add Unit')
              : quickKind === 'brand' ? tr('Add Brand')
                : quickKind === 'location' ? tr('Add Location')
                  : quickKind === 'material' ? tr('Add Scientific Material')
                    : quickKind === 'manufacturer' ? tr('Add Manufacturer')
                      : tr('Add Vendor')}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {quickError && <Alert severity="error" onClose={() => setQuickError(null)}>{quickError}</Alert>}
            {quickKind !== 'vendor' && quickKind !== 'manufacturer' && (
              <TextField
                label={tr('Code')}
                value={(() => {
                  if (quickKind === 'material') {
                    let max = 0; for (const m of useScientificMaterialStore.getState().materials) { const match = /^SCI-(\d+)$/.exec(m.materialCode.trim()); if (match) max = Math.max(max, Number(match[1])); }
                    return `SCI-${String(max + 1).padStart(4, '0')}`;
                  }
                  const source = quickKind === 'category' ? useItemCategoryStore.getState().categories.map((c) => c.categoryCode)
                    : quickKind === 'unit' ? useUnitStore.getState().units.map((u) => u.unitCode)
                      : quickKind === 'brand' ? useBrandStore.getState().brands.map((b) => b.brandCode)
                        : quickKind === 'location' ? useLocationStore.getState().locations.map((l) => l.locationCode)
                          : [];
                  const prefix = quickKind === 'category' ? 'CAT' : quickKind === 'unit' ? 'UNT' : quickKind === 'brand' ? 'BRD' : quickKind === 'location' ? 'LOC' : '';
                  let max = 0; for (const code of source) { const m = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(String(code).trim()); if (m) max = Math.max(max, Number(m[1])); }
                  return prefix ? `${prefix}-${String(max + 1).padStart(3, '0')}` : tr('Assigned automatically');
                })()}
                size="small"
                disabled
                helperText={tr('Assigned automatically by sequence.')}
                fullWidth
              />
            )}
            <TextField
              label={tr('English name')}
              value={quickEn}
              onChange={(e) => setQuickEn(e.target.value)}
              size="small"
              required
              fullWidth
            />
            <TextField
              label={tr('Arabic name')}
              value={quickAr}
              onChange={(e) => setQuickAr(e.target.value)}
              size="small"
              required
              fullWidth
              slotProps={{ htmlInput: { dir: 'rtl', style: { textAlign: 'right' } } }}
            />
            {quickKind === 'category' && (
              <FormControl size="small" fullWidth>
                <InputLabel id="quick-parent-category-label">{tr('Parent category')}</InputLabel>
                <Select
                  labelId="quick-parent-category-label"
                  label={tr('Parent category')}
                  value={quickParentCategoryId}
                  onChange={(e) => setQuickParentCategoryId(String(e.target.value ?? ''))}
                >
                  <MenuItem value=""><em>{tr('None (top level)')}</em></MenuItem>
                  {itemCategories.map((c) => (
                    <MenuItem key={c.categoryId} value={String(c.categoryId)}>
                      {c.categoryCode} · {itemCategoryLabel(c)}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            )}
            {quickKind === 'material' && (
              <TextField
                label={tr('Description')}
                value={quickDescription}
                onChange={(e) => setQuickDescription(e.target.value)}
                size="small"
                fullWidth
                multiline
                minRows={2}
              />
            )}
            <FormControlLabel
              control={<Switch checked={quickActive} onChange={(e) => setQuickActive(e.target.checked)} />}
              label={quickActive ? tr('Active') : tr('Inactive')}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setQuickKind(null)} disabled={quickSaving}><T>Cancel</T></Button>
          <Button variant="contained" onClick={() => void saveQuickAdd()} disabled={quickSaving}
            startIcon={quickSaving ? <CircularProgress size={16} color="inherit" /> : <AddIcon />}>
            {quickSaving ? tr('Saving...') : tr('Add')}
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  );
}

function Section({
  icon, title, caption, action, children,
}: {
  icon: ReactNode;
  title: string;
  caption?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Paper variant="outlined" sx={{ borderRadius: 2.5, overflow: 'hidden' }}>
      <Stack
        direction="row"
        spacing={1.25}
        sx={{ alignItems: 'center', px: 2, py: 1.25, borderBottom: '1px solid', borderColor: 'divider', bgcolor: '#f8fafc' }}
      >
        <Box
          sx={(t) => ({
            width: 30,
            height: 30,
            flexShrink: 0,
            borderRadius: 1.5,
            display: 'grid',
            placeItems: 'center',
            bgcolor: alpha(t.palette.primary.main, 0.08),
            color: 'primary.main',
            '& svg': { fontSize: 18 },
          })}
        >
          {icon}
        </Box>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="subtitle2" sx={{ lineHeight: 1.3 }}>{title}</Typography>
          {caption && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>
              {caption}
            </Typography>
          )}
        </Box>
        {action}
      </Stack>
      <Box sx={{ p: 2 }}>{children}</Box>
    </Paper>
  );
}

// Compact toggle tile for the dbo.items flags. Each switch owns one boolean so enabling, say, a
// serial number never silently changes controlledStatus or the VAT rate.
function FlagSwitch({
  label, hint, checked, onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Paper
      variant="outlined"
      sx={{ px: 1.5, py: 1, borderRadius: 2, display: 'flex', alignItems: 'center', gap: 1.25 }}
    >
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" sx={{ fontWeight: 600 }}>{label}</Typography>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.3 }}>
          {hint}
        </Typography>
      </Box>
      <Switch
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        slotProps={{ input: { 'aria-label': label } }}
      />
    </Paper>
  );
}

function LadderTile({
  label, price, hint, highlight,
}: {
  label: string;
  price: number;
  hint: string;
  highlight?: boolean;
}) {
  return (
    <Box
      sx={(t) => ({
        px: 1.25,
        py: 1,
        borderRadius: 1.5,
        border: '1px solid',
        borderColor: highlight ? alpha(t.palette.primary.main, 0.35) : 'divider',
        bgcolor: highlight ? alpha(t.palette.primary.main, 0.06) : 'background.paper',
      })}
    >
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', fontWeight: 600 }}>
        {label}
      </Typography>
      <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.25 }}>
        {formatUnitPrice(price)} <Typography component="span" variant="caption" color="text.secondary"><T>SAR</T></Typography>
      </Typography>
      <Typography variant="caption" color="text.secondary">{hint}</Typography>
    </Box>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Box sx={{ px: 1.25, py: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1.5 }}>
      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
        {label}
      </Typography>
      <Typography variant="body2" sx={{ fontWeight: 700 }}>{value}</Typography>
      {hint && <Typography variant="caption" color="text.secondary">{hint}</Typography>}
    </Box>
  );
}
