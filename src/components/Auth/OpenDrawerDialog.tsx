import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Dialog, DialogTitle, DialogContent, DialogActions, TextField, Button, Typography, Alert, FormControl, FormControlLabel, FormLabel, Radio, RadioGroup, Stack } from '@mui/material';
import { useShiftStore } from '../../store/shiftStore';
import { useAuthStore } from '../../store/authStore';
import { useHardwareStore } from '../../store/hardwareStore';
import { useSettingsStore } from '../../store/settingsStore';
import { openCashDrawer } from '../../api/hardwareApi';
import { formatMoney } from '../../utils/format';
import { DENOMINATIONS, denominationLinesFromQuantities, denominationTotal } from '../../utils/denominations';

import { T, useT } from '../../i18n';
// Blocks the whole app behind having an open drawer for the logged-in cashier - mirrors the
// backend rule (PosController/PosReturnController both reject a sale/return with no open shift).
// Not dismissible: there's no "skip" because every sale needs a shift to attach to.
export default function OpenDrawerDialog() {
  const tr = useT();
  const [openingFloat, setOpeningFloat] = useState('0');
  const [shiftType, setShiftType] = useState<'individual' | 'shared'>('individual');
  const [joinExisting, setJoinExisting] = useState(false);
  const [terminalCode, setTerminalCode] = useState(() => localStorage.getItem('pos-terminal-code') ?? '');
  const [denominationQtys, setDenominationQtys] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const open = useShiftStore((s) => s.open);
  const joinShared = useShiftStore((s) => s.joinShared);
  const cashierName = useAuthStore((s) => s.session?.fullName);
  const logout = useAuthStore((s) => s.logout);
  const navigate = useNavigate();

  async function handleOpen() {
    const amount = Number(openingFloat);
    if (shiftType === 'shared' && !terminalCode.trim()) {
      setError('Enter the terminal code for the shared drawer.');
      return;
    }
    if (!joinExisting && (!Number.isFinite(amount) || amount < 0)) {
      setError('Enter a valid opening float amount.');
      return;
    }
    // Optional opening count: when entered, its total must match the float (server enforces
    // the same rule in exact decimal; this is the fast client-side check).
    const openingDenominations = denominationLinesFromQuantities(denominationQtys);
    const openingDenominationTotal = denominationTotal(openingDenominations);
    if (!joinExisting && openingDenominations.length > 0 && Math.abs(openingDenominationTotal - amount) > 0.004) {
      setError('Opening denomination total does not match the opening float.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      // Branch snapshot: only a terminal the server has actually configured stamps its branch;
      // an unconfigured terminal sends nothing (server stores null) rather than the fallback id.
      const settings = useSettingsStore.getState().settings;
      const branchId = settings.branchConfigured === true ? settings.branchId : undefined;
      if (shiftType === 'shared') {
        localStorage.setItem('pos-terminal-code', terminalCode.trim());
        // Joining reuses the terminal's existing float/drawer - only a new shared shift takes one.
        if (joinExisting) await joinShared(terminalCode.trim());
        else await open(amount, { shiftType: 2, terminalCode: terminalCode.trim(), branchId, openingDenominations });
      } else {
        await open(amount, { branchId, openingDenominations });
      }
      // The shift is the cashier's drawer session, so starting it is also when the physical
      // drawer should be pulsed. Best effort: a printer fault must not block the shift.
      const hardware = useHardwareStore.getState().hardware;
      if (hardware.drawerConnection !== 'disabled' && hardware.openDrawerOnShiftOpen) {
        openCashDrawer('shift open').catch(() => undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to open drawer.');
    } finally {
      setSubmitting(false);
    }
  }

  const openingDenominations = denominationLinesFromQuantities(denominationQtys);
  const openingDenominationTotal = denominationTotal(openingDenominations);

  return (
    <Dialog open fullWidth maxWidth="sm">
      <DialogTitle><T>Open Drawer</T></DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {cashierName}<T>, enter the starting cash float to begin your shift.</T>
        </Typography>
        {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
        <FormControl sx={{ mb: 2 }} disabled={submitting}>
          <FormLabel id="shift-type-label"><T>Shift Type</T></FormLabel>
          <RadioGroup
            aria-labelledby="shift-type-label"
            value={shiftType}
            onChange={(e) => setShiftType(e.target.value as 'individual' | 'shared')}
          >
            <FormControlLabel value="individual" control={<Radio />} label={tr('My own drawer (individual)')} />
            <FormControlLabel value="shared" control={<Radio />} label={tr('Shared terminal drawer')} />
          </RadioGroup>
        </FormControl>
        {shiftType === 'shared' && (
          <>
            <TextField
              label={tr('Terminal Code')}
              value={terminalCode}
              onChange={(e) => setTerminalCode(e.target.value)}
              fullWidth
              required
              disabled={submitting}
              slotProps={{ htmlInput: { maxLength: 50 } }}
              sx={{ mb: 2 }}
            />
            <FormControl sx={{ mb: 2 }} disabled={submitting}>
              <FormLabel id="shared-mode-label"><T>Shared Shift</T></FormLabel>
              <RadioGroup
                aria-labelledby="shared-mode-label"
                value={joinExisting ? 'join' : 'open'}
                onChange={(e) => setJoinExisting(e.target.value === 'join')}
              >
                <FormControlLabel value="open" control={<Radio />} label={tr('Open new shared shift')} />
                <FormControlLabel value="join" control={<Radio />} label={tr('Join existing shared shift')} />
              </RadioGroup>
            </FormControl>
          </>
        )}
        {!joinExisting && (
          <>
            <TextField
              label={tr('Opening Float (SAR)')}
              type="number"
              value={openingFloat}
              onChange={(e) => setOpeningFloat(e.target.value)}
              fullWidth
              autoFocus
              disabled={submitting}
            />
            <Stack spacing={0.75} sx={{ mt: 1.5 }}>
              <Typography variant="subtitle2"><T>Denomination Count (optional)</T></Typography>
              <Stack direction="row" sx={{ flexWrap: 'wrap', gap: 0.75 }}>
                {DENOMINATIONS.map((denomination) => (
                  <TextField
                    key={denomination}
                    label={`${denomination}`}
                    type="number"
                    size="small"
                    sx={{ width: 76 }}
                    value={denominationQtys[denomination] ?? ''}
                    onChange={(e) => setDenominationQtys((prev) => ({ ...prev, [denomination]: e.target.value }))}
                    disabled={submitting}
                    slotProps={{ htmlInput: { min: 0, step: 1, 'aria-label': `${tr('Quantity of')} ${denomination}` } }}
                  />
                ))}
              </Stack>
              {openingDenominations.length > 0 && (
                <Typography
                  variant="caption"
                  color={Math.abs(openingDenominationTotal - Number(openingFloat)) > 0.004 ? 'error.main' : 'text.secondary'}
                >
                  {tr('Denominations total')}: {formatMoney(openingDenominationTotal)} SAR
                </Typography>
              )}
            </Stack>
          </>
        )}
      </DialogContent>
      <DialogActions sx={{ flexDirection: 'column', gap: 1, px: 3, pb: 2 }}>
        <Button variant="contained" onClick={handleOpen} disabled={submitting} fullWidth>
          {submitting ? tr("Opening...") : tr("Open Drawer")}
        </Button>
        {/* Without this, logging into the wrong account traps the cashier here - the dialog's
            backdrop blocks the sign-out button in the sidebar behind it. */}
        <Button
          size="small"
          color="inherit"
          disabled={submitting}
          onClick={() => {
            logout();
            navigate('/login', { replace: true });
          }}
        >
          <T>Wrong account? Sign out</T>
        </Button>
      </DialogActions>
    </Dialog>
  );
}
