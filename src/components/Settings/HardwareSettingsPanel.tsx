// Settings > Hardware. Chooses how the till reaches the payment terminal, the cash drawer and the
// customer display. Configuration only: the drivers live in the local dotnet-pos service, and with
// everything Disabled the register keeps working with no hardware at all.
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Divider, FormControlLabel, Paper,
  Stack, TextField, ToggleButton, ToggleButtonGroup, Typography, useTheme,
} from '@mui/material';
import { alpha, type Theme } from '@mui/material/styles';
import PointOfSaleOutlinedIcon from '@mui/icons-material/PointOfSaleOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import MonitorOutlinedIcon from '@mui/icons-material/MonitorOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import RestartAltOutlinedIcon from '@mui/icons-material/RestartAltOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutlineOutlined';
import { T, useT } from '../../i18n';
import { useHardwareStore } from '../../store/hardwareStore';
import { validateHardwareSettings } from '../../utils/hardware';
import { getHardwareSettings, saveHardwareSettings, showCustomerDisplay } from '../../api/hardwareApi';
import { useToolbarToggleStyles } from '../common/tabStyles';
import {
  CUSTOMER_DISPLAY_CONNECTIONS, DRAWER_CONNECTIONS, TERMINAL_CONNECTIONS,
  type HardwareSettings,
} from '../../types/hardware';

// A connection is one of three things, and the colour says which without reading: off, a test
// driver, or real hardware. The same vocabulary is reused by the chips and the selected buttons.
type Tone = 'off' | 'test' | 'live';

const TONE_LABEL: Record<Tone, string> = { off: 'Disabled', test: 'Test mode', live: 'Live' };
const TONE_CHIP: Record<Tone, 'default' | 'warning' | 'success'> = { off: 'default', test: 'warning', live: 'success' };
const TONE_DOT: Record<Tone, string> = { off: 'grey.500', test: 'warning.main', live: 'success.main' };

function toneFor(connection: string): Tone {
  if (connection === 'disabled') return 'off';
  if (connection === 'mock') return 'test';
  return 'live';
}

// Selected options carry the tone colour; unselected stay quiet so the eye lands on what is on.
// Colours are resolved from the theme (not fixed palette steps) because the dark palette's
// lightened mains (#3fa97c / #d99757) fail 4.5:1 with white text, while their `dark` steps
// pass in both modes. "Off" is neutral: action.selected + primary text in either mode.
function toneButtonSx(tone: Tone, theme: Theme) {
  return {
    textTransform: 'none',
    fontWeight: 500,
    color: theme.palette.text.secondary,
    borderColor: theme.palette.divider,
    bgcolor: theme.palette.background.paper,
    '&:hover': { bgcolor: theme.palette.action.hover },
    '&.Mui-selected': {
      fontWeight: 700,
      ...(tone === 'off'
        ? {
            bgcolor: theme.palette.action.selected,
            color: theme.palette.text.primary,
            '&:hover': { bgcolor: theme.palette.action.selected, filter: 'brightness(0.97)' },
          }
        : {
            bgcolor: tone === 'live' ? theme.palette.success.dark : theme.palette.warning.dark,
            color: '#ffffff',
            '&:hover': {
              bgcolor: tone === 'live' ? theme.palette.success.dark : theme.palette.warning.dark,
              filter: 'brightness(1.12)',
            },
          }),
    },
  };
}

function StatusChip({ connection }: { connection: string }) {
  const tone = toneFor(connection);
  return (
    <Chip
      size="small"
      color={TONE_CHIP[tone]}
      variant={tone === 'off' ? 'outlined' : 'filled'}
      label={<T>{TONE_LABEL[tone]}</T>}
      sx={{ height: 22, '& .MuiChip-label': { px: 1, fontSize: 12 } }}
    />
  );
}

function SectionHeader({
  icon, title, connection, caption,
}: { icon: ReactNode; title: string; connection: string; caption: string }) {
  const theme = useTheme();
  const tone = toneFor(connection);
  const toneColor =
    tone === 'live' ? theme.palette.success.main : tone === 'test' ? theme.palette.warning.main : theme.palette.text.secondary;
  return (
    <Box>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.25 }}>
        <Box
          sx={{
            display: 'grid', placeItems: 'center', width: 32, height: 32, borderRadius: 1.5,
            color: toneColor,
            bgcolor: alpha(toneColor, theme.palette.mode === 'dark' ? 0.16 : 0.1),
            flex: '0 0 auto',
          }}
        >
          {icon}
        </Box>
        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>{title}</T></Typography>
        <StatusChip connection={connection} />
      </Stack>
      <Typography variant="caption" color="text.secondary"><T>{caption}</T></Typography>
    </Box>
  );
}

export default function HardwareSettingsPanel() {
  const tr = useT();
  const muiTheme = useTheme();
  const { groupSx: toolbarGroupSx, buttonSx: toolbarButtonSx } = useToolbarToggleStyles();
  const { hardware, update } = useHardwareStore();
  const [form, setForm] = useState<HardwareSettings>(hardware);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [serviceOnline, setServiceOnline] = useState<boolean | null>(null);
  const [testing, setTesting] = useState(false);
  const [displayTest, setDisplayTest] = useState<{ ok: boolean; message: string } | null>(null);

  // The local service is the source of truth for the drivers; the store is the offline cache that
  // keeps the form usable when it is not running.
  useEffect(() => {
    let cancelled = false;
    getHardwareSettings()
      .then((remote) => {
        if (cancelled) return;
        setServiceOnline(true);
        // Merge over the local form so a field the service does not know yet is never erased.
        setForm((current) => ({ ...current, ...remote }));
        update(remote);
      })
      .catch(() => { if (!cancelled) setServiceOnline(false); });
    return () => { cancelled = true; };
  }, [update]);

  function set<K extends keyof HardwareSettings>(key: K, value: HardwareSettings[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const errors = validateHardwareSettings(form);
  const hasErrors = Object.keys(errors).length > 0;
  // Save only lights up when there is something to save - a permanently enabled button teaches
  // nothing about whether the last click did anything.
  const dirty = useMemo(() => JSON.stringify(form) !== JSON.stringify(hardware), [form, hardware]);
  const terminalOn = form.terminalConnection !== 'disabled';
  const drawerOn = form.drawerConnection !== 'disabled';
  const displayOn = form.customerDisplayConnection !== 'disabled';

  async function testDisplay() {
    setTesting(true);
    setDisplayTest(null);
    try {
      await showCustomerDisplay('PHARMACY', 'READY');
      setDisplayTest({ ok: true, message: tr('Display test sent.') });
    } catch (err) {
      setDisplayTest({ ok: false, message: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  }

  function save() {
    if (hasErrors || !dirty) return;
    update(form);
    setRemoteError(null);
    setSaving(true);
    saveHardwareSettings(form)
      .then(() => {
        setServiceOnline(true);
        setSaved(true);
        setTimeout(() => setSaved(false), 2500);
      })
      .catch((err) => {
        // The store keeps the choice for the next attempt, but the drivers still read the old
        // file until the service accepts it - say so instead of pretending it was applied.
        setRemoteError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => setSaving(false));
  }

  const summary = [
    { label: 'Terminal', connection: form.terminalConnection },
    { label: 'Drawer', connection: form.drawerConnection },
    { label: 'Display', connection: form.customerDisplayConnection },
  ];

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={2.5}>
        <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
          {summary.map((entry) => (
            <Chip
              key={entry.label}
              size="small"
              variant="outlined"
              icon={<Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: TONE_DOT[toneFor(entry.connection)], ml: 1 }} />}
              label={`${tr(entry.label)}: ${tr(TONE_LABEL[toneFor(entry.connection)])}`}
            />
          ))}
        </Stack>

        {/* ---------------------------------- payment terminal ------------------------------- */}
        <Box>
          <SectionHeader
            icon={<PointOfSaleOutlinedIcon fontSize="small" />}
            title="Payment terminal"
            connection={form.terminalConnection}
            caption="Card tenders are sent to the terminal before the sale completes. The terminal approves the amount and its reference is stored on the payment."
          />
          <ToggleButtonGroup
            exclusive
            size="small"
            value={form.terminalConnection}
            onChange={(_e, value) => { if (value) set('terminalConnection', value); }}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}
          >
            {TERMINAL_CONNECTIONS.map((c) => (
              <ToggleButton key={c.id} value={c.id} sx={toneButtonSx(toneFor(c.id), muiTheme)}>{tr(c.label)}</ToggleButton>
            ))}
          </ToggleButtonGroup>

          {terminalOn && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 1.5 }}>
              {form.terminalConnection !== 'mock' && (
                <TextField
                  size="small"
                  fullWidth
                  label={tr(form.terminalConnection === 'serial' ? 'Serial port' : form.terminalConnection === 'cloud' ? 'Service URL' : 'Terminal host')}
                  value={form.terminalAddress}
                  onChange={(e) => set('terminalAddress', e.target.value)}
                  error={!!errors.terminalAddress}
                  helperText={errors.terminalAddress ?? tr('From the terminal integration sheet.')}
                />
              )}
              {form.terminalConnection === 'tcp' && (
                <TextField
                  size="small"
                  type="number"
                  label={tr('Port')}
                  value={form.terminalPort || ''}
                  onChange={(e) => set('terminalPort', Number(e.target.value))}
                  error={!!errors.terminalPort}
                  helperText={errors.terminalPort}
                  sx={{ width: 160 }}
                />
              )}
              {form.terminalConnection !== 'mock' && (
                <TextField
                  size="small"
                  label={tr('Terminal ID')}
                  value={form.terminalId}
                  onChange={(e) => set('terminalId', e.target.value)}
                  error={!!errors.terminalId}
                  helperText={errors.terminalId}
                  sx={{ width: 200 }}
                />
              )}
              <TextField
                size="small"
                type="number"
                label={tr('Timeout (ms)')}
                value={form.terminalTimeoutMs}
                onChange={(e) => set('terminalTimeoutMs', Number(e.target.value))}
                error={!!errors.terminalTimeoutMs}
                helperText={errors.terminalTimeoutMs}
                sx={{ width: 180 }}
              />
            </Stack>
          )}

          {terminalOn && (
            <Stack spacing={1.5} sx={{ mt: 1.5 }}>
              <Box>
                <Typography variant="caption" color="text.secondary"><T>Split card tenders</T></Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={form.splitTenderMode}
                  onChange={(_e, value) => { if (value) set('splitTenderMode', value); }}
                  sx={{ ...toolbarGroupSx, display: 'flex', flexWrap: 'wrap', mt: 0.5 }}
                >
                  <ToggleButton value="per-tender" sx={toolbarButtonSx}><T>One call per card row</T></ToggleButton>
                  <ToggleButton value="summed" sx={toolbarButtonSx}><T>One call for the summed amount</T></ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary"><T>When the terminal is unreachable</T></Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={form.offlineCardPolicy}
                  onChange={(_e, value) => { if (value) set('offlineCardPolicy', value); }}
                  sx={{ ...toolbarGroupSx, display: 'flex', flexWrap: 'wrap', mt: 0.5 }}
                >
                  <ToggleButton value="block" sx={toolbarButtonSx}><T>Block the card sale</T></ToggleButton>
                  <ToggleButton value="manual-approval" sx={toolbarButtonSx}><T>Allow a manual approval code</T></ToggleButton>
                </ToggleButtonGroup>
              </Box>
            </Stack>
          )}
        </Box>

        <Divider />

        {/* ------------------------------------ cash drawer ----------------------------------- */}
        <Box>
          <SectionHeader
            icon={<AccountBalanceWalletOutlinedIcon fontSize="small" />}
            title="Cash drawer"
            connection={form.drawerConnection}
            caption="The drawer opens through the receipt printer's kick-out line or a USB relay. It is only opened when cash is involved, never on a card-only sale."
          />
          <ToggleButtonGroup
            exclusive
            size="small"
            value={form.drawerConnection}
            onChange={(_e, value) => { if (value) set('drawerConnection', value); }}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}
          >
            {DRAWER_CONNECTIONS.map((c) => (
              <ToggleButton key={c.id} value={c.id} sx={toneButtonSx(toneFor(c.id), muiTheme)}>{tr(c.label)}</ToggleButton>
            ))}
          </ToggleButtonGroup>

          {drawerOn && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 1.5 }}>
              {form.drawerConnection === 'printer' && (
                <TextField
                  size="small"
                  fullWidth
                  label={tr('Receipt printer name')}
                  value={form.drawerPrinter}
                  onChange={(e) => set('drawerPrinter', e.target.value)}
                  error={!!errors.drawerPrinter}
                  helperText={errors.drawerPrinter ?? tr('The Windows printer that carries the drawer kick line.')}
                />
              )}
              {form.drawerConnection === 'relay' && (
                <TextField
                  size="small"
                  fullWidth
                  label={tr('Relay port')}
                  value={form.drawerPort}
                  onChange={(e) => set('drawerPort', e.target.value)}
                  error={!!errors.drawerPort}
                  helperText={errors.drawerPort}
                />
              )}
              {form.drawerConnection === 'printer' && (
                <Box sx={{ minWidth: 170 }}>
                  <Typography variant="caption" color="text.secondary"><T>Kick pin</T></Typography>
                  <ToggleButtonGroup
                    exclusive
                    size="small"
                    value={form.drawerPin}
                    onChange={(_e, value) => { if (value !== null) set('drawerPin', value); }}
                    sx={{ ...toolbarGroupSx, display: 'flex', mt: 0.5 }}
                  >
                    <ToggleButton value={0} sx={toolbarButtonSx}><T>Pin 0</T></ToggleButton>
                    <ToggleButton value={1} sx={toolbarButtonSx}><T>Pin 1</T></ToggleButton>
                  </ToggleButtonGroup>
                </Box>
              )}
            </Stack>
          )}

          {drawerOn && (
            <Stack sx={{ mt: 1 }}>
              <FormControlLabel
                control={<Checkbox checked={form.openDrawerOnCashSale} onChange={(e) => set('openDrawerOnCashSale', e.target.checked)} />}
                label={tr('Open on a cash sale')}
              />
              <FormControlLabel
                control={<Checkbox checked={form.openDrawerOnCashRefund} onChange={(e) => set('openDrawerOnCashRefund', e.target.checked)} />}
                label={tr('Open on a cash refund')}
              />
              <FormControlLabel
                control={<Checkbox checked={form.openDrawerOnShiftOpen} onChange={(e) => set('openDrawerOnShiftOpen', e.target.checked)} />}
                label={tr('Open when the shift starts')}
              />
            </Stack>
          )}
        </Box>

        <Divider />

        {/* -------------------------------- customer display -------------------------------- */}
        <Box>
          <SectionHeader
            icon={<MonitorOutlinedIcon fontSize="small" />}
            title="Customer display"
            connection={form.customerDisplayConnection}
            caption="Shows the amount due and the paid total on the customer-facing line display."
          />
          <ToggleButtonGroup
            exclusive
            size="small"
            value={form.customerDisplayConnection}
            onChange={(_e, value) => { if (value) set('customerDisplayConnection', value); }}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}
          >
            {CUSTOMER_DISPLAY_CONNECTIONS.map((c) => (
              <ToggleButton key={c.id} value={c.id} sx={toneButtonSx(toneFor(c.id), muiTheme)}>{tr(c.label)}</ToggleButton>
            ))}
          </ToggleButtonGroup>

          {displayOn && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 1.5, alignItems: 'flex-start' }}>
              {form.customerDisplayConnection === 'tcp' && (
                <>
                  <TextField
                    size="small"
                    fullWidth
                    label={tr('Display address')}
                    value={form.customerDisplayAddress}
                    onChange={(e) => set('customerDisplayAddress', e.target.value)}
                    error={!!errors.customerDisplayAddress}
                    helperText={errors.customerDisplayAddress}
                  />
                  <TextField
                    size="small"
                    type="number"
                    label={tr('Port')}
                    value={form.customerDisplayPort || ''}
                    onChange={(e) => set('customerDisplayPort', Number(e.target.value))}
                    error={!!errors.customerDisplayPort}
                    helperText={errors.customerDisplayPort}
                    sx={{ width: 160 }}
                  />
                </>
              )}
              {form.customerDisplayConnection === 'serial' && (
                <TextField
                  size="small"
                  label={tr('Serial port')}
                  placeholder="COM4"
                  value={form.customerDisplayPortName}
                  onChange={(e) => set('customerDisplayPortName', e.target.value)}
                  error={!!errors.customerDisplayPortName}
                  helperText={errors.customerDisplayPortName ?? tr('USB display port from Device Manager')}
                  sx={{ width: 200 }}
                />
              )}
              <TextField
                size="small"
                type="number"
                label={tr('Columns')}
                value={form.customerDisplayColumns}
                onChange={(e) => set('customerDisplayColumns', Number(e.target.value))}
                error={!!errors.customerDisplayColumns}
                helperText={errors.customerDisplayColumns}
                sx={{ width: 140 }}
              />
              <Button
                variant="outlined"
                color="info"
                onClick={testDisplay}
                disabled={hasErrors || testing}
                startIcon={testing ? <CircularProgress size={14} /> : undefined}
              >
                <T>Test display</T>
              </Button>
            </Stack>
          )}
          {displayTest && (
            <Alert severity={displayTest.ok ? 'success' : 'warning'} sx={{ mt: 1 }}>
              {displayTest.message}
            </Alert>
          )}
        </Box>

        <Divider />

        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap' }}>
          <Button
            variant="contained"
            onClick={save}
            disabled={!dirty || hasErrors || saving}
            startIcon={saving ? <CircularProgress size={14} color="inherit" /> : <SaveOutlinedIcon />}
          >
            <T>Save hardware settings</T>
          </Button>
          {dirty && (
            <Button variant="outlined" color="secondary" startIcon={<RestartAltOutlinedIcon />} onClick={() => setForm(hardware)}>
              <T>Discard changes</T>
            </Button>
          )}
          <Box sx={{ flex: 1 }} />
          <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box
              sx={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                bgcolor: serviceOnline === false ? 'error.main' : serviceOnline ? 'success.main' : 'grey.400',
              }}
            />
            <Typography variant="caption" color="text.secondary">
              {serviceOnline === false
                ? <T>Local hardware service offline</T>
                : serviceOnline
                  ? <T>Local hardware service connected</T>
                  : <T>Checking the local hardware service…</T>}
            </Typography>
          </Stack>
        </Stack>

        {saved && (
          <Alert severity="success" icon={<CheckCircleOutlineIcon />} sx={{ py: 0 }}>
            <T>Hardware settings saved.</T>
          </Alert>
        )}
        {remoteError && (
          <Alert severity="warning">
            <T>Saved on this terminal, but the local hardware service did not accept it:</T> {remoteError}
          </Alert>
        )}
      </Stack>
    </Paper>
  );
}
