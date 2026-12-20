import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, FormControlLabel, IconButton, InputLabel, MenuItem, Paper, Select, Stack, Switch, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import PeopleOutlinedIcon from '@mui/icons-material/PeopleOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import {
  createCourier, getDeliverySettings, listCouriers, listDeliveryOrders, updateCourier,
  updateDeliveryOrder, updateDeliverySettings,
} from '../../api/deliveryApi';
import type {
  Courier, CourierKind, DeliveryOrder, DeliveryOrderStatus, DeliverySettings,
} from '../../types/delivery';
import { useAuthStore } from '../../store/authStore';
import { formatMoney, formatQty } from '../../utils/format';
import DeliveryOrderDialog from './DeliveryOrderDialog';
import PageHeader from '../common/PageHeader';
import { T, useT } from '../../i18n';

const STATUS_COLOR: Record<DeliveryOrderStatus, 'default' | 'warning' | 'primary' | 'info' | 'success' | 'error'> = {
  new: 'warning',
  preparing: 'primary',
  ready: 'info',
  out_for_delivery: 'default',
  delivered: 'success',
  cancelled: 'default',
  rejected: 'error',
};

const STATUS_LABEL: Record<DeliveryOrderStatus, string> = {
  new: 'New',
  preparing: 'Preparing',
  ready: 'Ready',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  rejected: 'Rejected',
};

const NEXT_STEP: Partial<Record<DeliveryOrderStatus, { status: DeliveryOrderStatus; label: string }>> = {
  new: { status: 'preparing', label: 'Start preparing' },
  preparing: { status: 'ready', label: 'Mark ready' },
  ready: { status: 'out_for_delivery', label: 'Send out for delivery' },
  out_for_delivery: { status: 'delivered', label: 'Mark delivered' },
};

const SOURCE_LABEL: Record<string, string> = {
  phone: 'Phone', whatsapp: 'WhatsApp', web: 'Web', branch: 'Branch', platform: 'Platform',
};

// Bilingual customer message for the current order stage. Sent via a wa.me deep link - the
// pharmacist confirms in WhatsApp itself; nothing is auto-sent from the till.
function customerMessage(order: DeliveryOrder, courier: Courier | undefined): string {
  const firstName = order.customerName.trim().split(/\s+/)[0] ?? '';
  const stop = order.status === 'out_for_delivery'
    ? `Your order ${order.orderNo} is on its way${courier ? ` with ${courier.name}` : ''}. Please keep ${formatMoney(order.paymentMode === 'cod' ? order.totalInclVat : 0)} ${order.paymentMode === 'cod' ? 'ready for cash on delivery' : ''}. — Al-Shifa Pharmacy\n` +
      `طلبك ${order.orderNo} في الطريق${courier ? ` مع ${courier.name}` : ''}. يرجى تجهيز المبلغ عند الاستلام. — صيدلية الشفاء`
    : order.status === 'delivered'
      ? `Your order ${order.orderNo} has been delivered. Thank you for shopping with Al-Shifa Pharmacy.\nطلبك ${order.orderNo} تم توصيله. شكراً لتسوقك مع صيدلية الشفاء.`
      : `Your order ${order.orderNo} is being prepared. — Al-Shifa Pharmacy\nطلبك ${order.orderNo} قيد التجهيز. — صيدلية الشفاء`;
  return firstName ? `Hello ${firstName},\n${stop}` : stop;
}

function whatsAppLinkFor(order: DeliveryOrder, courier: Courier | undefined): string | null {
  const digits = order.customerPhone.replace(/\D/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('00') ? digits.slice(2) : digits.startsWith('0') ? `966${digits.slice(1)}` : digits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(customerMessage(order, courier))}`;
}

function isTerminal(status: DeliveryOrderStatus): boolean {
  return status === 'delivered' || status === 'cancelled' || status === 'rejected';
}

// Delivery Phase 1 screens: the branch order queue, couriers and branch delivery settings.
// Orders are branch-local operational data, so this page is a server read like Stock
// Transfers - it needs the server and says so instead of failing silently.
export default function DeliveryOrdersPage() {
  const tr = useT();
  const isAdmin = useAuthStore((s) => s.session?.isAdmin === true);
  const [orders, setOrders] = useState<DeliveryOrder[]>([]);
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [settings, setSettings] = useState<DeliverySettings | null>(null);
  const [status, setStatus] = useState<DeliveryOrderStatus | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [couriersOpen, setCouriersOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const courierById = useMemo(
    () => new Map(couriers.map((courier) => [courier.id, courier])),
    [couriers],
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setOrders(await listDeliveryOrders(status));
      setError(null);
    } catch (err) {
      setOrders([]);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [status]);

  const loadCouriers = useCallback(async () => {
    try {
      setCouriers(await listCouriers());
    } catch {
      // Courier names are cosmetic in the queue; ids still render.
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    getDeliverySettings()
      .then((result) => { if (!cancelled) setSettings(result); })
      .catch(() => {
        // Without settings the page still shows the queue; creating orders surfaces the error.
      });
    void loadCouriers();
    return () => { cancelled = true; };
  }, [loadCouriers]);

  async function patch(id: string, patch: Parameters<typeof updateDeliveryOrder>[1]) {
    setBusyId(id);
    setError(null);
    try {
      await updateDeliveryOrder(id, patch);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<TwoWheelerOutlinedIcon fontSize="small" />}
        iconColor="#1b5e20"
        title={<T>Delivery Orders</T>}
        subtitle={<T>Customer orders for home delivery from this branch, prepared in the shared SQL ledger</T>}
      >
        <Button variant="outlined" startIcon={<PeopleOutlinedIcon />} onClick={() => setCouriersOpen(true)}>
          <T>Couriers</T>
        </Button>
        {isAdmin && (
          <Button variant="outlined" startIcon={<SettingsOutlinedIcon />} onClick={() => setSettingsOpen(true)}>
            <T>Delivery settings</T>
          </Button>
        )}
        <Button
          variant="contained" startIcon={<AddIcon />}
          disabled={settings !== null && !settings.enabled}
          onClick={() => setCreateOpen(true)}
        >
          <T>New delivery order</T>
        </Button>
      </PageHeader>

      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', my: 2 }}>
        <FormControl size="small" sx={{ minWidth: 180 }}>
          <InputLabel id="delivery-status"><T>Status</T></InputLabel>
          <Select
            labelId="delivery-status"
            label={tr('Status')}
            value={status}
            onChange={(e) => setStatus(e.target.value as DeliveryOrderStatus | 'all')}
          >
            <MenuItem value="all"><T>All</T></MenuItem>
            {(Object.keys(STATUS_LABEL) as DeliveryOrderStatus[]).map((value) => (
              <MenuItem key={value} value={value}>{tr(STATUS_LABEL[value])}</MenuItem>
            ))}
          </Select>
        </FormControl>
        {loading && <CircularProgress size={22} />}
      </Stack>

      {settings && !settings.enabled && (
        <Alert severity="info" sx={{ mb: 2 }}>
          <T>Delivery is disabled for this branch. An administrator can enable it in Delivery settings.</T>
        </Alert>
      )}
      {notice && notice.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2 }} onClose={() => setNotice(null)}>
          {notice.join(' · ')}
        </Alert>
      )}
      {error && <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert>}

      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Order</T></TableCell>
              <TableCell><T>Source</T></TableCell>
              <TableCell align="right"><T>Lines</T></TableCell>
              <TableCell align="right"><T>Units</T></TableCell>
              <TableCell align="right"><T>Total</T></TableCell>
              <TableCell><T>Payment</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell><T>Courier</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {!loading && orders.length === 0 && (
              <TableRow>
                <TableCell colSpan={9}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No delivery orders for this filter.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {orders.map((order) => {
              const next = NEXT_STEP[order.status];
              const courier = order.courierId ? courierById.get(order.courierId) : undefined;
              return (
                <TableRow key={order.id} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>{order.orderNo}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {order.customerName} · {order.customerPhone}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    {tr(SOURCE_LABEL[order.source] ?? order.source)}
                    {order.platformName && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {order.platformName} {order.platformOrderNo ?? ''}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell align="right">{formatQty(order.lineCount ?? 0)}</TableCell>
                  <TableCell align="right">{formatQty(order.totalQty ?? 0)}</TableCell>
                  <TableCell align="right">{formatMoney(order.totalInclVat)}</TableCell>
                  <TableCell>
                    {order.paymentMode === 'cod' ? tr('Cash on delivery') : tr('Prepaid')}
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {order.paymentStatus}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Chip size="small" label={tr(STATUS_LABEL[order.status])} color={STATUS_COLOR[order.status]} variant="outlined" />
                  </TableCell>
                  <TableCell>
                    {isTerminal(order.status) ? (
                      <Typography variant="body2">{courier?.name ?? '—'}</Typography>
                    ) : (
                      <Select
                        size="small" displayEmpty value={order.courierId ?? ''}
                        aria-label={tr('Assign courier')}
                        onChange={(e) => void patch(order.id, { courierId: e.target.value || null })}
                        disabled={busyId === order.id}
                        sx={{ minWidth: 130 }}
                      >
                        <MenuItem value=""><em>{tr('Unassigned')}</em></MenuItem>
                        {couriers.map((entry) => (
                          <MenuItem key={entry.id} value={entry.id}>{entry.name}</MenuItem>
                        ))}
                      </Select>
                    )}
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                      {whatsAppLinkFor(order, courier) && (
                        <Button
                          size="small" variant="outlined" color="success"
                          startIcon={<WhatsAppIcon fontSize="small" />}
                          component="a"
                          href={whatsAppLinkFor(order, courier)!}
                          target="_blank" rel="noopener noreferrer"
                          aria-label={`${tr('Notify customer on WhatsApp')} ${order.orderNo}`}
                        >
                          <T>WhatsApp</T>
                        </Button>
                      )}
                      <IconButton
                        size="small"
                        aria-label={`${tr('Call customer')} ${order.customerPhone}`}
                        title={tr('Call customer')}
                        component="a"
                        href={`tel:${order.customerPhone}`}
                      >
                        <CallOutlinedIcon fontSize="small" />
                      </IconButton>
                      {order.paymentMode === 'cod' && order.paymentStatus === 'unpaid' && order.status === 'delivered' && (
                        <Button
                          size="small" variant="outlined" color="success"
                          disabled={busyId === order.id}
                          onClick={() => void patch(order.id, { paymentStatus: 'paid' })}
                        >
                          <T>Mark COD paid</T>
                        </Button>
                      )}
                      {next && (
                        <Button
                          size="small" variant="contained"
                          disabled={busyId === order.id}
                          onClick={() => void patch(order.id, { status: next.status })}
                        >
                          {tr(next.label)}
                        </Button>
                      )}
                      {!isTerminal(order.status) && (
                        <Button
                          size="small" color="error"
                          disabled={busyId === order.id}
                          onClick={() => void patch(order.id, { status: 'cancelled' })}
                        >
                          <T>Cancel</T>
                        </Button>
                      )}
                    </Stack>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Paper>

      {createOpen && (
        <DeliveryOrderDialog
          open
          settings={settings}
          onClose={() => setCreateOpen(false)}
          onCreated={(warnings) => {
            setCreateOpen(false);
            setNotice(warnings.length ? warnings : null);
            void load();
          }}
        />
      )}

      {couriersOpen && (
        <CouriersDialog
          open
          couriers={couriers}
          isAdmin={isAdmin}
          onClose={() => setCouriersOpen(false)}
          onChanged={() => void loadCouriers()}
        />
      )}

      {settingsOpen && settings && (
        <DeliverySettingsDialog
          open
          settings={settings}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next) => {
            setSettings(next);
            setSettingsOpen(false);
          }}
        />
      )}
    </Box>
  );
}

function CouriersDialog({ open, couriers, isAdmin, onClose, onChanged }: {
  open: boolean;
  couriers: Courier[];
  isAdmin: boolean;
  onClose: () => void;
  onChanged: () => void;
}) {
  const tr = useT();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [kind, setKind] = useState<CourierKind>('employee');
  const [vehicle, setVehicle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function add() {
    setError(null);
    if (!name.trim() || !phone.trim()) {
      setError(tr('Courier name and phone are required.'));
      return;
    }
    setSaving(true);
    try {
      await createCourier({ name: name.trim(), phone: phone.trim(), kind, vehicle: vehicle.trim() || null });
      setName('');
      setPhone('');
      setVehicle('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }

  async function deactivate(id: string) {
    setError(null);
    try {
      await updateCourier(id, { isActive: false });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle><T>Couriers</T></DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {couriers.length === 0 && (
            <Typography variant="body2" color="text.secondary">
              <T>No active couriers in this branch yet.</T>
            </Typography>
          )}
          <Stack spacing={1}>
            {couriers.map((courier) => (
              <Box key={courier.id} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" sx={{ fontWeight: 600 }}>{courier.name}</Typography>
                  <Typography variant="caption" color="text.secondary">
                    {courier.phone} · {courier.kind === 'employee' ? tr('Employee') : tr('External')}{courier.vehicle ? ` · ${courier.vehicle}` : ''}
                  </Typography>
                </Box>
                {isAdmin && (
                  <Button size="small" color="error" onClick={() => void deactivate(courier.id)}>
                    <T>Deactivate</T>
                  </Button>
                )}
              </Box>
            ))}
          </Stack>

          {isAdmin && (
            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
              <TextField size="small" label={tr('Name')} value={name} onChange={(e) => setName(e.target.value)} sx={{ flex: 1, minWidth: 140 }} />
              <TextField size="small" label={tr('Phone')} value={phone} onChange={(e) => setPhone(e.target.value)} sx={{ flex: 1, minWidth: 120 }} />
              <TextField select size="small" label={tr('Kind')} value={kind} onChange={(e) => setKind(e.target.value as CourierKind)} sx={{ minWidth: 130 }}>
                <MenuItem value="employee">{tr('Employee')}</MenuItem>
                <MenuItem value="external">{tr('External')}</MenuItem>
              </TextField>
              <TextField size="small" label={tr('Vehicle')} value={vehicle} onChange={(e) => setVehicle(e.target.value)} sx={{ minWidth: 130 }} />
              <Button variant="outlined" onClick={() => void add()} disabled={saving}>
                {saving ? <T>Saving…</T> : <T>Add courier</T>}
              </Button>
            </Box>
          )}

          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose}><T>Close</T></Button>
      </DialogActions>
    </Dialog>
  );
}

function DeliverySettingsDialog({ open, settings, onClose, onSaved }: {
  open: boolean;
  settings: DeliverySettings;
  onClose: () => void;
  onSaved: (settings: DeliverySettings) => void;
}) {
  const tr = useT();
  const [enabled, setEnabled] = useState(settings.enabled);
  const [defaultCourierKind, setDefaultCourierKind] = useState<CourierKind>(settings.defaultCourierKind);
  const [feeMode, setFeeMode] = useState<'flat' | 'per_km'>(settings.feeMode);
  const [baseFee, setBaseFee] = useState(String(settings.baseFee));
  const [perKmRate, setPerKmRate] = useState(String(settings.perKmRate));
  const [maxFee, setMaxFee] = useState(settings.maxFee === null ? '' : String(settings.maxFee));
  const [freeAboveAmount, setFreeAboveAmount] = useState(settings.freeAboveAmount === null ? '' : String(settings.freeAboveAmount));
  const [codEnabled, setCodEnabled] = useState(settings.codEnabled);
  const [prepaidEnabled, setPrepaidEnabled] = useState(settings.prepaidEnabled);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    setError(null);
    setSaving(true);
    try {
      const saved = await updateDeliverySettings({
        enabled,
        defaultCourierKind,
        feeMode,
        baseFee: Number(baseFee) || 0,
        perKmRate: Number(perKmRate) || 0,
        maxFee: maxFee.trim() === '' ? null : Number(maxFee),
        freeAboveAmount: freeAboveAmount.trim() === '' ? null : Number(freeAboveAmount),
        codEnabled,
        prepaidEnabled,
      });
      onSaved(saved);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  const numberProps = { inputLabel: { shrink: true }, htmlInput: { min: 0, step: 0.25 } };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle><T>Delivery settings</T></DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            <T>Branch delivery configuration. Fees are snapshotted onto each order at creation, so changes only affect new orders.</T>
          </Typography>
          <FormControlLabel
            control={<Switch checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />}
            label={tr('Enable delivery in this branch')}
          />
          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
            <TextField select size="small" label={tr('Default courier kind')} value={defaultCourierKind} onChange={(e) => setDefaultCourierKind(e.target.value as CourierKind)} sx={{ minWidth: 180 }}>
              <MenuItem value="employee">{tr('Employee')}</MenuItem>
              <MenuItem value="external">{tr('External')}</MenuItem>
            </TextField>
            <TextField select size="small" label={tr('Fee mode')} value={feeMode} onChange={(e) => setFeeMode(e.target.value as 'flat' | 'per_km')} sx={{ minWidth: 160 }}>
              <MenuItem value="flat">{tr('Flat fee')}</MenuItem>
              <MenuItem value="per_km">{tr('Per kilometre')}</MenuItem>
            </TextField>
          </Box>
          <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap' }}>
            <TextField size="small" type="number" label={tr('Base fee')} value={baseFee} onChange={(e) => setBaseFee(e.target.value)} slotProps={numberProps} sx={{ width: 140 }} />
            {feeMode === 'per_km' && (
              <TextField size="small" type="number" label={tr('Per km rate')} value={perKmRate} onChange={(e) => setPerKmRate(e.target.value)} slotProps={numberProps} sx={{ width: 150 }} />
            )}
            <TextField size="small" type="number" label={tr('Max fee (optional)')} value={maxFee} onChange={(e) => setMaxFee(e.target.value)} slotProps={numberProps} sx={{ width: 170 }} />
            <TextField size="small" type="number" label={tr('Free above (optional)')} value={freeAboveAmount} onChange={(e) => setFreeAboveAmount(e.target.value)} slotProps={numberProps} sx={{ width: 190 }} />
          </Box>
          <FormControlLabel
            control={<Switch checked={codEnabled} onChange={(e) => setCodEnabled(e.target.checked)} />}
            label={tr('Cash on delivery')}
          />
          <FormControlLabel
            control={<Switch checked={prepaidEnabled} onChange={(e) => setPrepaidEnabled(e.target.checked)} />}
            label={tr('Prepaid (payment link)')}
          />
          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onClose} disabled={saving}><T>Cancel</T></Button>
        <Button variant="contained" onClick={() => void save()} disabled={saving}>
          {saving ? <T>Saving…</T> : <T>Save settings</T>}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
