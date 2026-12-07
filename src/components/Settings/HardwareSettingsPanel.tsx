// Settings > Hardware. Chooses how the till reaches the payment terminal and the cash drawer.
// This screen is configuration only: the drivers live in the local dotnet-pos service, and a
// register with no hardware keeps working with both connections set to Disabled.
import { useEffect, useState } from 'react';
import {
  Alert, Box, Button, Checkbox, Divider, FormControlLabel, Paper, Stack, TextField,
  ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import { T, useT } from '../../i18n';
import { useHardwareStore } from '../../store/hardwareStore';
import { validateHardwareSettings } from '../../utils/hardware';
import { getHardwareSettings, saveHardwareSettings, showCustomerDisplay } from '../../api/hardwareApi';
import {
  CUSTOMER_DISPLAY_CONNECTIONS, DRAWER_CONNECTIONS, TERMINAL_CONNECTIONS,
  type HardwareSettings,
} from '../../types/hardware';

export default function HardwareSettingsPanel() {
  const tr = useT();
  const { hardware, update } = useHardwareStore();
  const [form, setForm] = useState<HardwareSettings>(hardware);
  const [saved, setSaved] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [displayTest, setDisplayTest] = useState<{ ok: boolean; message: string } | null>(null);

  // The local service is the source of truth for the drivers; the store is the offline cache that
  // keeps the form usable when it is not running.
  useEffect(() => {
    let cancelled = false;
    getHardwareSettings()
      .then((remote) => {
        if (cancelled) return;
        // Merge over the local form so a field the service does not know yet is never erased.
        setForm((current) => ({ ...current, ...remote }));
        update(remote);
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, [update]);

  function set<K extends keyof HardwareSettings>(key: K, value: HardwareSettings[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const errors = validateHardwareSettings(form);
  const hasErrors = Object.keys(errors).length > 0;
  const terminalOn = form.terminalConnection !== 'disabled';
  const drawerOn = form.drawerConnection !== 'disabled';
  const displayOn = form.customerDisplayConnection !== 'disabled';

  async function testDisplay() {
    setDisplayTest(null);
    try {
      await showCustomerDisplay('PHARMACY', 'READY');
      setDisplayTest({ ok: true, message: tr('Display test sent.') });
    } catch (err) {
      setDisplayTest({ ok: false, message: err instanceof Error ? err.message : String(err) });
    }
  }

  function save() {
    if (hasErrors) return;
    update(form);
    setRemoteError(null);
    saveHardwareSettings(form)
      .then(() => {
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
      })
      .catch((err) => {
        // The store keeps the choice for the next attempt, but the drivers still read the old
        // file until the service accepts it - say so instead of pretending it was applied.
        setRemoteError(err instanceof Error ? err.message : String(err));
      });
  }

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={2.5}>
        {/* ---------------------------------- payment terminal ------------------------------- */}
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Payment terminal</T></Typography>
          <Typography variant="caption" color="text.secondary">
            <T>Card tenders are sent to the terminal before the sale completes. The terminal approves
            the amount and its reference is stored on the payment.</T>
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={form.terminalConnection}
            onChange={(_e, value) => { if (value) set('terminalConnection', value); }}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}
          >
            {TERMINAL_CONNECTIONS.map((c) => (
              <ToggleButton key={c.id} value={c.id}>{tr(c.label)}</ToggleButton>
            ))}
          </ToggleButtonGroup>

          {terminalOn && (
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mt: 1.5 }}>
              {form.terminalConnection !== 'mock' && (
                <TextField
                  size="small"
                  fullWidth
                  label={tr(
                    form.terminalConnection === 'serial' ? 'Serial port'
                      : form.terminalConnection === 'cloud' ? 'Service URL'
                        : 'Terminal host',
                  )}
                  value={form.terminalAddress}
                  onChange={(e) => set('terminalAddress', e.target.value)}
                  error={!!errors.terminalAddress}
                  helperText={errors.terminalAddress}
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
                  sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}
                >
                  <ToggleButton value="per-tender"><T>One call per card row</T></ToggleButton>
                  <ToggleButton value="summed"><T>One call for the summed amount</T></ToggleButton>
                </ToggleButtonGroup>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary"><T>When the terminal is unreachable</T></Typography>
                <ToggleButtonGroup
                  exclusive
                  size="small"
                  value={form.offlineCardPolicy}
                  onChange={(_e, value) => { if (value) set('offlineCardPolicy', value); }}
                  sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}
                >
                  <ToggleButton value="block"><T>Block the card sale</T></ToggleButton>
                  <ToggleButton value="manual-approval"><T>Allow a manual approval code</T></ToggleButton>
                </ToggleButtonGroup>
              </Box>
            </Stack>
          )}
        </Box>

        <Divider />

        {/* ------------------------------------ cash drawer ----------------------------------- */}
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Cash drawer</T></Typography>
          <Typography variant="caption" color="text.secondary">
            <T>The drawer opens through the receipt printer's kick-out line or a USB relay. It is only
            opened when cash is involved, never on a card-only sale.</T>
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={form.drawerConnection}
            onChange={(_e, value) => { if (value) set('drawerConnection', value); }}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}
          >
            {DRAWER_CONNECTIONS.map((c) => (
              <ToggleButton key={c.id} value={c.id}>{tr(c.label)}</ToggleButton>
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
                    sx={{ display: 'flex', mt: 0.5 }}
                  >
                    <ToggleButton value={0}><T>Pin 0</T></ToggleButton>
                    <ToggleButton value={1}><T>Pin 1</T></ToggleButton>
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
          <Typography variant="subtitle1" sx={{ fontWeight: 700 }}><T>Customer display</T></Typography>
          <Typography variant="caption" color="text.secondary">
            <T>Shows the amount due and the paid total on the customer-facing line display.</T>
          </Typography>
          <ToggleButtonGroup
            exclusive
            size="small"
            value={form.customerDisplayConnection}
            onChange={(_e, value) => { if (value) set('customerDisplayConnection', value); }}
            sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 1 }}
          >
            {CUSTOMER_DISPLAY_CONNECTIONS.map((c) => (
              <ToggleButton key={c.id} value={c.id}>{tr(c.label)}</ToggleButton>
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
              <Button variant="outlined" onClick={testDisplay} disabled={hasErrors}>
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

        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
          <Button variant="contained" onClick={save} disabled={hasErrors}>
            <T>Save hardware settings</T>
          </Button>
          <Typography variant="caption" color="text.secondary">
            <T>Stored on this terminal. The local hardware service reads them.</T>
          </Typography>
          {saved && <Alert severity="success" sx={{ py: 0 }}><T>Hardware settings saved.</T></Alert>}
        </Stack>
        {remoteError && (
          <Alert severity="warning">
            <T>Saved on this terminal, but the local hardware service did not accept it:</T> {remoteError}
          </Alert>
        )}
      </Stack>
    </Paper>
  );
}
