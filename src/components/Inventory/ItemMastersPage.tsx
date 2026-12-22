// Second-level masters screen inside Item Master. The four tables behind the item form (Categories,
// Units, Brands, Locations) are managed here: add, edit and activate/disable. Delete is deliberately
// absent because existing items refer to these rows by id or label. Every write goes through the SQL
// master API first and only updates the offline copy after SQL accepts it, so a till cannot invent a
// code that another branch will never see.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, FormControl,
  FormHelperText, IconButton, InputLabel, MenuItem, Paper, Select, Stack, Switch, Tab, Table,
  TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Tabs, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SearchIcon from '@mui/icons-material/Search';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import StraightenOutlinedIcon from '@mui/icons-material/StraightenOutlined';
import LocalPharmacyOutlinedIcon from '@mui/icons-material/LocalPharmacyOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import ScienceOutlinedIcon from '@mui/icons-material/ScienceOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import {
  createCategory, updateCategory,
} from '../../api/itemCategoryApi';
import { createUnit, updateUnit } from '../../api/unitApi';
import { createLocation, updateLocation } from '../../api/locationApi';
import { createBrand, updateBrand } from '../../api/brandApi';
import { createScientificMaterial, updateScientificMaterial, getItemsByMaterial, getScientificMaterials } from '../../api/scientificMaterialApi';
import type { ScientificMaterialItem } from '../../types/scientificMaterial';
import type { MasterWritePayload } from '../../api/masterRequest';
import { masterTabsSx, useMasterTabStyles } from '../common/tabStyles';
import { useItemCategoryStore } from '../../store/itemCategoryStore';
import { useUnitStore } from '../../store/unitStore';
import { useBrandStore } from '../../store/brandStore';
import { useScientificMaterialStore } from '../../store/scientificMaterialStore';
import { useLocationStore } from '../../store/locationStore';
import { T, useT } from '../../i18n';

type MasterKind = 'categories' | 'units' | 'brands' | 'locations' | 'materials';
type StatusFilter = 'all' | 'active' | 'inactive';

interface MasterRow {
  id: number;
  code: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
  parentCategoryId?: number | null;
  description?: string | null;
}

interface Draft {
  code: string;
  nameEn: string;
  nameAr: string;
  isActive: boolean;
  parentCategoryId: string;
  description: string;
}

const EMPTY_DRAFT: Draft = { code: '', nameEn: '', nameAr: '', isActive: true, parentCategoryId: '', description: '' };

const KINDS: Array<{
  key: MasterKind;
  label: string;
  singular: string;
  icon: ReactElement;
  color: string;
  count: string;
}> = [
  { key: 'categories', label: 'Categories', singular: 'Category', icon: <CategoryOutlinedIcon fontSize="small" />, color: '#2563EB', count: 'categories' },
  { key: 'units', label: 'Units', singular: 'Unit', icon: <StraightenOutlinedIcon fontSize="small" />, color: '#0F766E', count: 'units' },
  { key: 'brands', label: 'Brands', singular: 'Brand', icon: <LocalPharmacyOutlinedIcon fontSize="small" />, color: '#7C3AED', count: 'brands' },
  { key: 'locations', label: 'Locations', singular: 'Location', icon: <PlaceOutlinedIcon fontSize="small" />, color: '#B45309', count: 'locations' },
  { key: 'materials', label: 'Scientific Materials', singular: 'Scientific Material', icon: <ScienceOutlinedIcon fontSize="small" />, color: '#0891B2', count: 'materials' },
];

export default function ItemMastersPage() {
  const tr = useT();
  const { masterTabSxFor } = useMasterTabStyles();
  const categories = useItemCategoryStore((s) => s.categories);
  const units = useUnitStore((s) => s.units);
  const brands = useBrandStore((s) => s.brands);
  const locations = useLocationStore((s) => s.locations);
  const materials = useScientificMaterialStore((s) => s.materials);
  const [itemsFor, setItemsFor] = useState<MasterRow | null>(null);
  const [materialItems, setMaterialItems] = useState<ScientificMaterialItem[]>([]);
  const [materialItemsError, setMaterialItemsError] = useState<string | null>(null);
  const [viewRow, setViewRow] = useState<MasterRow | null>(null);

  const [kind, setKind] = useState<MasterKind>('categories');
  const [filter, setFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [dialog, setDialog] = useState<{ open: boolean; row: MasterRow | null }>({ open: false, row: null });
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Materials have no offline seed fallback (unlike brands): refresh from SQL whenever the
  // tab is opened, so rows seeded after this terminal booted still appear without a reload.
  useEffect(() => {
    if (kind !== 'materials') return;
    let cancelled = false;
    getScientificMaterials()
      .then((rows) => { if (!cancelled) useScientificMaterialStore.getState().replaceMaterials(rows); })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      });
    return () => { cancelled = true; };
  }, [kind]);

  const englishNameRef = useRef<HTMLInputElement>(null);
  const creatingMaterial = kind === 'materials' && dialog.open && !dialog.row;
  useEffect(() => {
    if (!creatingMaterial) return;
    // Focus after the dialog transition settles (mount-time autoFocus would already have
    // been consumed while the dialog was closed/hidden).
    const t = setTimeout(() => englishNameRef.current?.focus(), 350);
    return () => clearTimeout(t);
  }, [creatingMaterial]);

  const active = KINDS.find((entry) => entry.key === kind)!;
  const allRows = useMemo<MasterRow[]>(() => {
    switch (kind) {
      case 'categories':
        return categories.map((c) => ({
          id: c.categoryId, code: c.categoryCode, nameEn: c.nameEn, nameAr: c.nameAr,
          isActive: c.isActive !== false, parentCategoryId: c.parentCategoryId ?? null,
        }));
      case 'units':
        return units.map((u) => ({
          id: u.unitId, code: u.unitCode, nameEn: u.nameEn, nameAr: u.nameAr, isActive: u.isActive !== false,
        }));
      case 'brands':
        return brands.map((b) => ({
          id: b.brandId, code: b.brandCode, nameEn: b.nameEn, nameAr: b.nameAr, isActive: b.isActive !== false,
        }));
      case 'locations':
        return locations.map((l) => ({
          id: l.locationId, code: l.locationCode, nameEn: l.nameEn, nameAr: l.nameAr, isActive: l.isActive !== false,
        }));
      case 'materials':
        return materials.map((m) => ({
          id: m.materialId, code: m.materialCode, nameEn: m.nameEn, nameAr: m.nameAr,
          isActive: m.isActive !== false, description: m.description ?? null,
        }));
    }
  }, [kind, categories, units, brands, locations, materials]);

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return allRows
      .filter((row) => {
        if (statusFilter === 'active' && !row.isActive) return false;
        if (statusFilter === 'inactive' && row.isActive) return false;
        if (!q) return true;
        return [row.code, row.nameEn, row.nameAr, row.description ?? ''].some((value) => value.toLowerCase().includes(q));
      })
      .sort((a, b) => a.id - b.id || a.nameEn.localeCompare(b.nameEn));
  }, [allRows, filter, statusFilter]);

  const activeCount = allRows.filter((row) => row.isActive).length;
  const parentLabel = (id: number | null | undefined) =>
    id ? categories.find((c) => c.categoryId === id)?.nameEn ?? `#${id}` : '—';

  function openCreate() {
    setError(null);
    setDraft(EMPTY_DRAFT);
    setDialog({ open: true, row: null });
  }

  function openEdit(row: MasterRow) {
    setError(null);
    setDraft({
      code: row.code,
      nameEn: row.nameEn,
      nameAr: row.nameAr,
      isActive: row.isActive,
      parentCategoryId: row.parentCategoryId ? String(row.parentCategoryId) : '',
      description: row.description ?? '',
    });
    setDialog({ open: true, row });
  }

  // SQL is authoritative: the offline store is updated only after the server accepts the row.
  async function persist(payload: MasterWritePayload, row: MasterRow | null): Promise<void> {
    switch (kind) {
      case 'categories': {
        const saved = row ? await updateCategory(row.id, payload) : await createCategory(payload);
        useItemCategoryStore.getState().upsertCategory(saved);
        break;
      }
      case 'units': {
        const saved = row ? await updateUnit(row.id, payload) : await createUnit(payload);
        useUnitStore.getState().upsertUnit(saved);
        break;
      }
      case 'brands': {
        const saved = row ? await updateBrand(row.id, payload) : await createBrand(payload);
        useBrandStore.getState().upsertBrand(saved);
        break;
      }
      case 'locations': {
        const saved = row ? await updateLocation(row.id, payload) : await createLocation(payload);
        useLocationStore.getState().upsertLocation(saved);
        break;
      }
      case 'materials': {
        const saved = row ? await updateScientificMaterial(row.id, payload) : await createScientificMaterial(payload);
        useScientificMaterialStore.getState().upsertMaterial(saved);
        break;
      }
    }
  }

  async function save() {
    if (!draft.nameEn.trim() || !draft.nameAr.trim()) {
      setError(tr('English name and Arabic name are both required.'));
      return;
    }
    setSaving(true);
    setError(null);
    const payload: MasterWritePayload = {
      // Scientific-material codes are always server-assigned; the dialog only previews the next one.
      code: kind === 'materials' && !dialog.row ? '' : draft.code.trim(),
      nameEn: draft.nameEn.trim(),
      nameAr: draft.nameAr.trim(),
      isActive: draft.isActive,
      ...(kind === 'categories'
        ? { parentCategoryId: draft.parentCategoryId ? Number(draft.parentCategoryId) : null }
        : {}),
      ...(kind === 'materials' ? { description: draft.description.trim() || null } : {}),
    };
    try {
      await persist(payload, dialog.row);
      setDialog({ open: false, row: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function toggle(row: MasterRow) {
    setBusyId(row.id);
    setError(null);
    try {
      await persist({
        code: row.code,
        nameEn: row.nameEn,
        nameAr: row.nameAr,
        isActive: !row.isActive,
        ...(kind === 'categories' ? { parentCategoryId: row.parentCategoryId ?? null } : {}),
        ...(kind === 'materials' ? { description: row.description ?? null } : {}),
      }, row);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  const columns = kind === 'categories' || kind === 'materials' ? 6 : 5;
  const countFor = (key: MasterKind) =>
    key === 'categories' ? categories.length
      : key === 'units' ? units.length
        : key === 'brands' ? brands.length
          : key === 'materials' ? materials.length
            : locations.length;

  // Preview of the next server-assigned SCI code (display only - the server assigns on save,
  // so a race with another terminal can still shift it by one).
  const nextMaterialCode = useMemo(() => {
    let max = 0;
    for (const m of materials) {
      const match = /^SCI-(\d+)$/.exec(m.materialCode.trim());
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `SCI-${String(max + 1).padStart(4, '0')}`;
  }, [materials]);

  const nextCodePreview = useMemo(() => {
    if (kind === 'materials') return nextMaterialCode;
    const source = kind === 'categories' ? categories.map((c) => c.categoryCode)
      : kind === 'units' ? units.map((u) => u.unitCode)
        : kind === 'brands' ? brands.map((b) => b.brandCode)
          : locations.map((l) => l.locationCode);
    const prefix = kind === 'categories' ? 'CAT' : kind === 'units' ? 'UNT' : kind === 'brands' ? 'BRD' : 'LOC';
    let max = 0;
    for (const code of source) {
      const m = new RegExp(`^${prefix}-(\\d+)$`, 'i').exec(String(code).trim());
      if (m) max = Math.max(max, Number(m[1]));
    }
    return `${prefix}-${String(max + 1).padStart(3, '0')}`;
  }, [kind, categories, units, brands, locations, nextMaterialCode]);

  async function openMaterialItems(row: MasterRow) {
    setItemsFor(row);
    setMaterialItems([]);
    setMaterialItemsError(null);
    try {
      setMaterialItems(await getItemsByMaterial(row.id));
    } catch (err) {
      setMaterialItemsError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Box sx={{ mt: 1 }}>
      <Tabs
        value={kind}
        onChange={(_, value: MasterKind) => { setKind(value); setFilter(''); setStatusFilter('all'); setError(null); }}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={masterTabsSx}
      >
        {KINDS.map((entry) => (
          <Tab
            key={entry.key}
            value={entry.key}
            icon={entry.icon}
            iconPosition="start"
            label={`${tr(entry.label)} (${countFor(entry.key)})`}
            aria-label={tr(entry.label)}
            sx={masterTabSxFor(entry.color)}
          />
        ))}
      </Tabs>

      <Stack direction="row" sx={{ justifyContent: 'space-between', alignItems: 'center', mb: 2, gap: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Chip size="small" variant="outlined" label={`${allRows.length} ${tr(active.count)}`} />
          <Chip size="small" variant="outlined" color="success" label={`${activeCount} ${tr('active')}`} />
        </Stack>
        <Button variant="contained" startIcon={<AddIcon />} onClick={openCreate} sx={{ flexShrink: 0 }}>
          {tr(`Add ${active.singular}`)}
        </Button>
      </Stack>

      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
        <T>Codes are assigned once by the SQL master and stay read-only on edit. Deactivate a row instead of deleting it, so existing items keep resolving.</T>
      </Typography>

      {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2 }}>
        <TextField
          fullWidth
          size="small"
          label={tr(`Search ${active.label.toLowerCase()} code / English / Arabic`)}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          slotProps={{ input: { startAdornment: <SearchIcon fontSize="small" sx={{ mr: 1, color: 'text.secondary' }} /> } }}
        />
        <Select
          size="small"
          inputProps={{ 'aria-label': `Filter ${active.label}` }}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          sx={{ minWidth: 170 }}
        >
          <MenuItem value="all"><T>All</T></MenuItem>
          <MenuItem value="active"><T>Active only</T></MenuItem>
          <MenuItem value="inactive"><T>Discontinued only</T></MenuItem>
        </Select>
      </Stack>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Code</T></TableCell>
              <TableCell><T>English name</T></TableCell>
              <TableCell><T>Arabic name</T></TableCell>
              {kind === 'categories' && <TableCell><T>Parent category</T></TableCell>}
              {kind === 'materials' && <TableCell><T>Description</T></TableCell>}
              <TableCell align="center"><T>Status</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={columns}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No master rows match this search.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={`${kind}-${row.id}`} hover>
                <TableCell sx={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{row.code}</TableCell>
                <TableCell>{row.nameEn}</TableCell>
                <TableCell dir="rtl" sx={{ textAlign: 'right' }}>{row.nameAr}</TableCell>
                {kind === 'categories' && <TableCell>{parentLabel(row.parentCategoryId)}</TableCell>}
                {kind === 'materials' && <TableCell>{row.description ?? '—'}</TableCell>}
                <TableCell align="center">
                  <Switch
                    checked={row.isActive}
                    disabled={busyId === row.id}
                    onChange={() => void toggle(row)}
                    slotProps={{ input: { 'aria-label': `${row.isActive ? tr('Disable') : tr('Activate')} ${row.nameEn}` } }}
                  />
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  <IconButton
                    size="small"
                    color="info"
                    aria-label={`${tr('View')} ${row.nameEn}`}
                    onClick={() => { if (kind === 'materials') { void openMaterialItems(row); } else { setViewRow(row); } }}
                  >
                    <VisibilityOutlinedIcon fontSize="small" />
                  </IconButton>
                  <IconButton
                    size="small"
                    color="primary"
                    aria-label={`${tr('Edit')} ${row.nameEn}`}
                    onClick={() => openEdit(row)}
                  >
                    <EditOutlinedIcon fontSize="small" />
                  </IconButton>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={dialog.open} onClose={() => setDialog({ open: false, row: null })} fullWidth maxWidth="sm">
        <DialogTitle>
          {dialog.row ? `${tr('Edit')} ${active.singular}` : `${tr('Add')} ${active.singular}`}
        </DialogTitle>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <TextField
              label={tr('Code')}
              value={!dialog.row ? nextCodePreview : draft.code}
              onChange={(e) => setDraft((d) => ({ ...d, code: e.target.value }))}
              size="small"
              disabled
              helperText={dialog.row
                ? tr('Code is stable — it cannot be changed after the row is created.')
                : tr('Assigned automatically by sequence.')}
              fullWidth
            />
            <TextField
              label={tr('English name')}
              inputRef={englishNameRef}
              value={draft.nameEn}
              onChange={(e) => setDraft((d) => ({ ...d, nameEn: e.target.value }))}
              size="small"
              required
              fullWidth
            />
            <TextField
              label={tr('Arabic name')}
              value={draft.nameAr}
              onChange={(e) => setDraft((d) => ({ ...d, nameAr: e.target.value }))}
              size="small"
              required
              fullWidth
              slotProps={{ htmlInput: { dir: 'rtl', style: { textAlign: 'right' } } }}
            />
            {kind === 'materials' && (
              <TextField
                label={tr('Description')}
                value={draft.description}
                onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                size="small"
                multiline
                rows={2}
                fullWidth
              />
            )}
            {kind === 'categories' && (
              <FormControl size="small" fullWidth>
                <InputLabel id="master-parent-category-label"><T>Parent category</T></InputLabel>
                <Select
                  labelId="master-parent-category-label"
                  label={tr('Parent category')}
                  value={draft.parentCategoryId}
                  onChange={(e) => setDraft((d) => ({ ...d, parentCategoryId: String(e.target.value ?? '') }))}
                >
                  <MenuItem value=""><em><T>Top level (no parent)</T></em></MenuItem>
                  {categories
                    .filter((c) => c.categoryId !== dialog.row?.id)
                    .map((c) => (
                      <MenuItem key={c.categoryId} value={String(c.categoryId)}>
                        #{c.categoryId} · {c.nameEn}
                      </MenuItem>
                    ))}
                </Select>
                <FormHelperText><T>Main → subcategory → item; leave empty for a main category.</T></FormHelperText>
              </FormControl>
            )}
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <Switch
                checked={draft.isActive}
                onChange={(e) => setDraft((d) => ({ ...d, isActive: e.target.checked }))}
                slotProps={{ input: { 'aria-label': 'Active master row' } }}
              />
              <Typography variant="body2"><T>Active — available in the Item Master dropdowns</T></Typography>
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setDialog({ open: false, row: null })} disabled={saving}><T>Cancel</T></Button>
          <Button variant="contained" onClick={() => void save()} disabled={saving}>
            {dialog.row ? tr('Save Changes') : tr('Add')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!viewRow} onClose={() => setViewRow(null)} maxWidth="sm" fullWidth>
        <DialogTitle>{tr('View')} {active.singular}</DialogTitle>
        <DialogContent>
          {viewRow && (
            <Stack spacing={1.25} sx={{ mt: 0.5 }}>
              <Typography variant="body2"><strong>{tr('Code')}:</strong> {viewRow.code}</Typography>
              <Typography variant="body2"><strong>{tr('English name')}:</strong> {viewRow.nameEn}</Typography>
              <Typography variant="body2" dir="rtl" sx={{ textAlign: 'right' }}><strong>{tr('Arabic name')}:</strong> {viewRow.nameAr}</Typography>
              {kind === 'categories' && <Typography variant="body2"><strong>{tr('Parent category')}:</strong> {parentLabel(viewRow.parentCategoryId)}</Typography>}
              {kind === 'materials' && <Typography variant="body2"><strong>{tr('Description')}:</strong> {viewRow.description ?? '—'}</Typography>}
              <Typography variant="body2"><strong>{tr('Status')}:</strong> {viewRow.isActive ? tr('Active') : tr('Inactive')}</Typography>
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setViewRow(null)}><T>Close</T></Button>
        </DialogActions>
      </Dialog>

      <Dialog open={itemsFor !== null} onClose={() => setItemsFor(null)} fullWidth maxWidth="md">
        <DialogTitle>
          {tr('Items containing')} {itemsFor?.nameEn}
        </DialogTitle>
        <DialogContent>
          {materialItemsError && <Alert severity="error" sx={{ mb: 2 }}>{materialItemsError}</Alert>}
          {materialItems.length === 0 && !materialItemsError ? (
            <Typography color="text.secondary"><T>No items use this material yet.</T></Typography>
          ) : (
            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Item</T></TableCell>
                    <TableCell><T>Code</T></TableCell>
                    <TableCell><T>Barcode</T></TableCell>
                    <TableCell align="right"><T>Strength</T></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {materialItems.map((row) => (
                    <TableRow key={row.itemId} hover>
                      <TableCell>{row.nameEn} · {row.nameAr}</TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{row.itemCode ?? '—'}</TableCell>
                      <TableCell sx={{ fontFamily: 'monospace' }}>{row.barcode}</TableCell>
                      <TableCell align="right">
                        {row.strengthValue !== null ? `${row.strengthValue} ${row.strengthUnit ?? ''}`.trim() : '—'}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setItemsFor(null)}><T>Close</T></Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
