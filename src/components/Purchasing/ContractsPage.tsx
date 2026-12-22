import { useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import { useContractStore, isContractActive, isContractExpiringSoon } from '../../store/contractStore';
import { useCatalogStore } from '../../store/catalogStore';
import { usePurchasingStore } from '../../store/purchasingStore';
import type { SupplierContract, SupplierContractLine, ContractStatus } from '../../types/contracts';
import { T, useT } from '../../i18n';

function todayIso() { return new Date().toISOString().slice(0, 10); }
function newId() { return `ctr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }
function nextContractNo(existing: SupplierContract[]) {
  const max = existing.reduce((m, c) => {
    const n = Number(String(c.contractNo).replace(/\D/g, ''));
    return Number.isFinite(n) ? Math.max(m, n) : m;
  }, 0);
  return `CTR-${String(max + 1).padStart(5, '0')}`;
}

const EMPTY = (contractNo: string): SupplierContract => ({
  id: newId(),
  contractNo,
  supplierId: '',
  supplierName: '',
  reference: '',
  startDate: todayIso(),
  endDate: '',
  status: 'active',
  lines: [],
  notes: '',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
});

export default function ContractsPage() {
  const tr = useT();
  const contracts = useContractStore((s) => s.contracts);
  const upsertContract = useContractStore((s) => s.upsertContract);
  const removeContract = useContractStore((s) => s.removeContract);
  const items = useCatalogStore((s) => s.items);
  const vendors = usePurchasingStore((s) => s.vendors);

  const [q, setQ] = useState('');
  const [draft, setDraft] = useState<SupplierContract | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<SupplierContract | null>(null);

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const sorted = [...contracts].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    if (!needle) return sorted;
    return sorted.filter((c) => [c.contractNo, c.supplierName, c.reference, c.notes].join(' ').toLowerCase().includes(needle));
  }, [contracts, q]);

  const openNew = () => setDraft(EMPTY(nextContractNo(contracts)));
  const openEdit = (c: SupplierContract) => setDraft(JSON.parse(JSON.stringify(c)) as SupplierContract);

  const save = () => {
    if (!draft) return;
    if (!draft.supplierId || !draft.startDate || !draft.endDate || draft.lines.length === 0) return;
    const supplier = vendors.find((v) => v.id === draft.supplierId);
    upsertContract({
      ...draft,
      supplierName: supplier?.nameEn || supplier?.nameAr || draft.supplierName,
      updatedAt: new Date().toISOString(),
      lines: draft.lines.filter((l) => l.itemId && l.agreedUnitPrice > 0),
    });
    setDraft(null);
  };

  const setLine = (idx: number, patch: Partial<SupplierContractLine>) => {
    if (!draft) return;
    const lines = draft.lines.slice();
    lines[idx] = { ...lines[idx], ...patch };
    setDraft({ ...draft, lines });
  };

  const addLine = () => {
    if (!draft) return;
    setDraft({ ...draft, lines: [...draft.lines, { itemId: '', itemNameEn: '', agreedUnitPrice: 0 }] });
  };

  const removeLine = (idx: number) => {
    if (!draft) return;
    setDraft({ ...draft, lines: draft.lines.filter((_, i) => i !== idx) });
  };

  const statusChip = (c: SupplierContract) => {
    const today = todayIso();
    if (c.status === 'cancelled') return <Chip size="small" label={tr('cancelled')} />;
    if (c.status === 'draft') return <Chip size="small" label={tr('draft')} color="default" />;
    if (!isContractActive(c, today)) return <Chip size="small" label={tr('expired')} color="warning" />;
    if (isContractExpiringSoon(c, 30)) return <Chip size="small" label={tr('expiring soon')} color="warning" />;
    return <Chip size="small" label={tr('active')} color="success" />;
  };

  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ mb: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
        <TextField size="small" label={tr('Search contracts')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ minWidth: 260 }} />
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />} onClick={openNew}><T>New contract</T></Button>
      </Stack>

      <Alert severity="info" sx={{ mb: 1.5 }}>
        <T>Contracts auto-fill the agreed purchase price when you select a supplier and item in a Purchase Invoice. Expired contracts never auto-fill.</T>
      </Alert>

      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Contract no.</T></TableCell>
              <TableCell><T>Supplier</T></TableCell>
              <TableCell><T>Period</T></TableCell>
              <TableCell><T>Items</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {filtered.length === 0 && (
              <TableRow><TableCell colSpan={6}><Typography color="text.secondary" sx={{ py: 2, textAlign: 'center' }}><T>No contracts</T></Typography></TableCell></TableRow>
            )}
            {filtered.map((c) => (
              <TableRow key={c.id} hover>
                <TableCell sx={{ fontWeight: 600 }}>{c.contractNo}</TableCell>
                <TableCell>{c.supplierName || c.supplierId}</TableCell>
                <TableCell>{c.startDate} → {c.endDate}</TableCell>
                <TableCell>{c.lines.length}</TableCell>
                <TableCell>{statusChip(c)}</TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  <Tooltip title={tr('Edit')}><IconButton size="small" color="primary" onClick={() => openEdit(c)} aria-label={`edit ${c.contractNo}`}><EditOutlinedIcon fontSize="small" /></IconButton></Tooltip>
                  <Tooltip title={tr('Delete')}><IconButton size="small" color="error" onClick={() => setConfirmDelete(c)} aria-label={`delete ${c.contractNo}`}><DeleteOutlineIcon fontSize="small" /></IconButton></Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Paper>

      <Dialog open={!!draft} onClose={() => setDraft(null)} fullWidth maxWidth="md">
        <DialogTitle>{draft && contracts.some((c) => c.id === draft.id) ? <T>Edit contract</T> : <T>New contract</T>}</DialogTitle>
        <DialogContent>
          {draft && (
            <Stack spacing={2} sx={{ mt: 0.5 }}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label={tr('Contract no.')} value={draft.contractNo} onChange={(e) => setDraft({ ...draft, contractNo: e.target.value })} size="small" sx={{ minWidth: 160 }} />
                <TextField select label={tr('Supplier')} value={draft.supplierId} onChange={(e) => setDraft({ ...draft, supplierId: e.target.value })} size="small" fullWidth>
                  <MenuItem value=""><em>{tr('Select supplier')}</em></MenuItem>
                  {vendors.map((v) => <MenuItem key={v.id} value={v.id}>{v.nameEn || v.nameAr}</MenuItem>)}
                </TextField>
                <TextField select label={tr('Status')} value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value as ContractStatus })} size="small" sx={{ minWidth: 160 }}>
                  <MenuItem value="draft"><T>draft</T></MenuItem>
                  <MenuItem value="active"><T>active</T></MenuItem>
                  <MenuItem value="expired"><T>expired</T></MenuItem>
                  <MenuItem value="cancelled"><T>cancelled</T></MenuItem>
                </TextField>
              </Stack>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField label={tr('Start date')} type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} size="small" slotProps={{ inputLabel: { shrink: true } }} fullWidth />
                <TextField label={tr('End date')} type="date" value={draft.endDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} size="small" slotProps={{ inputLabel: { shrink: true } }} fullWidth />
                <TextField label={tr('Reference')} value={draft.reference ?? ''} onChange={(e) => setDraft({ ...draft, reference: e.target.value })} size="small" fullWidth />
              </Stack>

              <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
                <Typography variant="subtitle2"><T>Agreed items</T></Typography>
                <Button size="small" startIcon={<AddIcon />} onClick={addLine}><T>Add item</T></Button>
              </Stack>

              {draft.lines.map((line, idx) => (
                <Stack key={idx} direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: 'flex-start' }}>
                  <Autocomplete
                    options={items}
                    value={items.find((i) => i.id === line.itemId) ?? null}
                    onChange={(_, item) => setLine(idx, { itemId: item?.id ?? '', itemNameEn: item?.nameEn, itemNameAr: item?.nameAr, packLevel: undefined })}
                    getOptionLabel={(i) => `${i.nameEn}${i.barcode ? ` (${i.barcode})` : ''}`}
                    renderInput={(params) => <TextField {...params} label={tr('Item')} size="small" />}
                    sx={{ flex: 2, minWidth: 220 }}
                  />
                  <TextField label={tr('Agreed price (SAR)')} type="number" size="small" value={line.agreedUnitPrice || ''} onChange={(e) => setLine(idx, { agreedUnitPrice: Number(e.target.value) })} sx={{ width: 160 }} />
                  <TextField label={tr('Note')} size="small" value={line.note ?? ''} onChange={(e) => setLine(idx, { note: e.target.value })} sx={{ flex: 1 }} />
                  <IconButton color="error" onClick={() => removeLine(idx)} aria-label="remove contract line"><DeleteOutlineIcon fontSize="small" /></IconButton>
                </Stack>
              ))}

              <TextField label={tr('Notes')} value={draft.notes ?? ''} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} size="small" multiline minRows={2} />
              {draft.lines.length === 0 && <Alert severity="warning"><T>Add at least one item with an agreed price.</T></Alert>}
            </Stack>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDraft(null)}><T>Cancel</T></Button>
          <Button variant="contained" onClick={save} disabled={!draft?.supplierId || !draft?.startDate || !draft?.endDate || !draft?.lines.some((l) => l.itemId && l.agreedUnitPrice > 0)}>
            <T>Save contract</T>
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={!!confirmDelete} onClose={() => setConfirmDelete(null)} maxWidth="xs" fullWidth>
        <DialogTitle><T>Delete contract</T></DialogTitle>
        <DialogContent><Typography variant="body2">{confirmDelete?.contractNo} — {confirmDelete?.supplierName}</Typography></DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setConfirmDelete(null)}><T>Cancel</T></Button>
          <Button color="error" variant="contained" onClick={() => { if (confirmDelete) removeContract(confirmDelete.id); setConfirmDelete(null); }}><T>Delete</T></Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
