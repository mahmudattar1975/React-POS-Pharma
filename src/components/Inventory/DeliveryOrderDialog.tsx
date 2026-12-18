import { useMemo, useState } from 'react';
import {
  Alert, Autocomplete, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle,
  IconButton, MenuItem, Stack, TextField, Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import { createDeliveryOrder } from '../../api/deliveryApi';
import type {
  CreateDeliveryOrderInput, DeliveryOrderLineInput, DeliverySettings, DeliverySource,
} from '../../types/delivery';
import { useCatalogStore } from '../../store/catalogStore';
import type { Item } from '../../types/catalog';
import { itemCodes } from '../../utils/itemMaster';
import { matchesGs1Scan } from '../../utils/gs1';
import { T, useT } from '../../i18n';

interface Props {
  open: boolean;
  settings: DeliverySettings | null;
  onClose: () => void;
  onCreated: (warnings: string[]) => void;
}

interface DraftLine {
  key: string;
  item: Item | null;
  qty: string;
  unitPrice: string;
}

let nextKey = 1;
function newLine(): DraftLine {
  return { key: `line-${nextKey++}`, item: null, qty: '1', unitPrice: '' };
}

const SOURCE_LABEL: Record<DeliverySource, string> = {
  phone: 'Phone', whatsapp: 'WhatsApp', web: 'Web', branch: 'Branch', platform: 'Platform',
};

// Phase 1 delivery intake: the cashier opens an order from a phone/WhatsApp call, a walk-in
// who will wait for home drop-off, or a platform tablet. Lines snapshot the shelf item and
// price at intake; the server re-resolves ids, recomputes totals and freezes the delivery
// fee from the branch settings (see server/src/delivery/validation.ts).
export default function DeliveryOrderDialog({ open, settings, onClose, onCreated }: Props) {
  const tr = useT();
  const items = useCatalogStore((s) => s.items);
  const initialMode = settings?.codEnabled === false ? 'prepaid' : 'cod';

  const [source, setSource] = useState<DeliverySource>('phone');
  const [platformName, setPlatformName] = useState('');
  const [platformOrderNo, setPlatformOrderNo] = useState('');
  const [platformCommission, setPlatformCommission] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [paymentMode, setPaymentMode] = useState<'cod' | 'prepaid'>(initialMode);
  const [wasfatyRefNo, setWasfatyRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const itemOptions = useMemo(() => items.filter((item) => item.barcode), [items]);
  const paymentModes = useMemo(() => {
    const modes: Array<{ value: 'cod' | 'prepaid'; label: string }> = [];
    if (settings?.codEnabled !== false) modes.push({ value: 'cod', label: tr('Cash on delivery') });
    if (settings?.prepaidEnabled) modes.push({ value: 'prepaid', label: tr('Prepaid') });
    return modes;
  }, [settings, tr]);

  function reset() {
    setSource('phone');
    setPlatformName('');
    setPlatformOrderNo('');
    setPlatformCommission('');
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setDistanceKm('');
    setPaymentMode(initialMode);
    setWasfatyRefNo('');
    setNotes('');
    setLines([newLine()]);
    setError(null);
    setSaving(false);
  }

  function close() {
    reset();
    onClose();
  }

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((current) => current.map((line) => {
      if (line.key !== key) return line;
      const next = { ...line, ...patch };
      if (patch.item && patch.unitPrice === undefined) next.unitPrice = String(patch.item.basePrice);
      return next;
    }));
  }

  async function submit() {
    setError(null);
    if (!customerName.trim() || !customerPhone.trim()) {
      setError(tr('Customer name and phone are required.'));
      return;
    }
    if (source === 'platform' && (!platformName.trim() || !platformOrderNo.trim())) {
      setError(tr('Platform name and platform order number are required.'));
      return;
    }
    const payloadLines: DeliveryOrderLineInput[] = [];
    const seen = new Set<string>();
    for (const line of lines) {
      if (!line.item) {
        setError(tr('Choose an item for every line.'));
        return;
      }
      const qty = Math.trunc(Number(line.qty));
      const unitPrice = Number(line.unitPrice);
      if (!Number.isFinite(qty) || qty <= 0) {
        setError(tr('Every quantity must be a positive whole number.'));
        return;
      }
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        setError(tr('Every unit price must be 0 or more.'));
        return;
      }
      if (seen.has(line.item.id)) {
        setError(tr('The same item appears twice; combine it into one line.'));
        return;
      }
      seen.add(line.item.id);
      payloadLines.push({
        itemId: line.item.id,
        itemNameEn: line.item.nameEn,
        itemNameAr: line.item.nameAr,
        qty,
        unitPrice,
        vatRate: line.item.vatRate,
        batchNo: null,
      });
    }

    const input: CreateDeliveryOrderInput = {
      id: `dlv-${crypto.randomUUID()}`,
      source,
      platformName: source === 'platform' ? platformName.trim() : null,
      platformOrderNo: source === 'platform' ? platformOrderNo.trim() : null,
      platformCommission: source === 'platform' && platformCommission.trim() !== '' ? Number(platformCommission) : null,
      customerName: customerName.trim(),
      customerPhone: customerPhone.trim(),
      customerAddress: customerAddress.trim() || null,
      notes: notes.trim() || null,
      paymentMode,
      distanceKm: distanceKm.trim() !== '' ? Number(distanceKm) : null,
      wasfatyRefNo: wasfatyRefNo.trim() || null,
      lines: payloadLines,
    };

    setSaving(true);
    try {
      const result = await createDeliveryOrder(input);
      reset();
      onCreated(result.warnings ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="md">
      <DialogTitle><T>New delivery order</T></DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            <T>The server computes the delivery fee from this branch&apos;s settings and freezes it on the order. Temperature-sensitive items are flagged back so they travel in a cooled bag.</T>
          </Typography>

          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
            <TextField select size="small" label={tr('Source')} value={source} onChange={(e) => setSource(e.target.value as DeliverySource)} sx={{ minWidth: 160 }}>
              {(Object.keys(SOURCE_LABEL) as DeliverySource[]).map((value) => (
                <MenuItem key={value} value={value}>{tr(SOURCE_LABEL[value])}</MenuItem>
              ))}
            </TextField>
            <TextField select size="small" label={tr('Payment')} value={paymentMode} onChange={(e) => setPaymentMode(e.target.value as 'cod' | 'prepaid')} sx={{ minWidth: 180 }}>
              {paymentModes.map((mode) => (
                <MenuItem key={mode.value} value={mode.value}>{mode.label}</MenuItem>
              ))}
            </TextField>
            {settings?.feeMode === 'per_km' && (
              <TextField
                size="small" type="number" label={tr('Distance (km)')} value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 0, step: 0.5 } }}
                sx={{ width: 150 }}
              />
            )}
          </Box>

          {source === 'platform' && (
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
              <TextField size="small" label={tr('Platform name')} value={platformName} onChange={(e) => setPlatformName(e.target.value)} sx={{ flex: 1, minWidth: 160 }} />
              <TextField size="small" label={tr('Platform order no.')} value={platformOrderNo} onChange={(e) => setPlatformOrderNo(e.target.value)} sx={{ flex: 1, minWidth: 160 }} />
              <TextField
                size="small" type="number" label={tr('Platform commission')} value={platformCommission}
                onChange={(e) => setPlatformCommission(e.target.value)}
                slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 0, step: 0.5 } }} sx={{ width: 190 }}
              />
            </Box>
          )}

          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
            <TextField size="small" label={tr('Customer name')} value={customerName} onChange={(e) => setCustomerName(e.target.value)} sx={{ flex: 1, minWidth: 180 }} />
            <TextField size="small" label={tr('Customer phone')} value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} sx={{ flex: 1, minWidth: 160 }} />
          </Box>
          <TextField size="small" label={tr('Address')} value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} fullWidth />
          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
            <TextField size="small" label={tr('Wasfaty reference (optional)')} value={wasfatyRefNo} onChange={(e) => setWasfatyRefNo(e.target.value)} sx={{ flex: 1, minWidth: 200 }} />
            <TextField size="small" label={tr('Notes')} value={notes} onChange={(e) => setNotes(e.target.value)} sx={{ flex: 1, minWidth: 200 }} />
          </Box>

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}><T>Lines</T></Typography>
            <Stack spacing={1.5}>
              {lines.map((line) => (
                <Box key={line.key} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
                  <Autocomplete<Item, false, false, false>
                    size="small"
                    options={itemOptions}
                    value={line.item}
                    getOptionLabel={(option) => `${option.nameEn} · ${option.barcode}`}
                    isOptionEqualToValue={(option, value) => option.id === value.id}
                    filterOptions={(options, state) => {
                      const q = state.inputValue.trim().toLowerCase();
                      if (!q) return [];
                      return options
                        .filter((option) =>
                          matchesGs1Scan(itemCodes(option), state.inputValue)
                          || option.nameEn.toLowerCase().includes(q)
                          || option.barcode.toLowerCase().includes(q)
                          || (option.itemCode ?? '').toLowerCase().includes(q))
                        .slice(0, 50);
                    }}
                    onChange={(_, value) => updateLine(line.key, { item: value })}
                    renderInput={(params) => (
                      <TextField {...params} size="small" label={tr('Item')} placeholder={tr('Search name, barcode or code')} />
                    )}
                    sx={{ flex: 1, minWidth: 0 }}
                  />
                  <TextField
                    size="small" type="number" label={tr('Qty')} value={line.qty}
                    onChange={(e) => updateLine(line.key, { qty: e.target.value })}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 1, step: 1 } }} sx={{ width: 90 }}
                  />
                  <TextField
                    size="small" type="number" label={tr('Unit price')} value={line.unitPrice}
                    onChange={(e) => updateLine(line.key, { unitPrice: e.target.value })}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 0, step: 0.25 } }} sx={{ width: 120 }}
                  />
                  <IconButton
                    aria-label={tr('Remove line')} sx={{ mt: 0.5 }}
                    onClick={() => setLines((current) => (current.length > 1 ? current.filter((row) => row.key !== line.key) : current))}
                    disabled={lines.length === 1}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Box>
              ))}
            </Stack>
            <Button
              size="small" startIcon={<AddIcon />}
              onClick={() => setLines((current) => [...current, newLine()])}
              sx={{ mt: 1 }}
            >
              <T>Add line</T>
            </Button>
          </Box>

          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={close} disabled={saving}><T>Cancel</T></Button>
        <Button variant="contained" onClick={() => void submit()} disabled={saving}>
          {saving ? <T>Saving…</T> : <T>Create order</T>}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
