import { Button, Dialog, DialogActions, DialogContent, DialogTitle, Paper, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';

import { T, useT } from '../../i18n';

const SHORTCUTS: Array<{ keys: string; action: string }> = [
  { keys: 'F1', action: 'Show keyboard shortcuts' },
  { keys: 'F2', action: 'Select customer' },
  { keys: 'F3', action: 'Scan / search; Price check scans without adding' },
  { keys: 'F4', action: 'Checkout' },
  { keys: 'F5', action: 'Hold sale' },
  { keys: 'F6', action: 'Line discount' },
  { keys: 'F8', action: 'Cancel current unsaved sale' },
  { keys: 'F12', action: 'Print receipt' },
  { keys: 'Ctrl+R', action: 'Reprint receipt' },
  { keys: 'Price check', action: 'Toggle no-add price + stock checking' },
  { keys: 'Ctrl+ArrowUp', action: 'Increase selected / first line quantity' },
  { keys: 'Ctrl+ArrowDown', action: 'Decrease selected / first line quantity' },
  { keys: 'Ctrl+=', action: 'Increase quantity' },
  { keys: 'Ctrl+-', action: 'Decrease quantity' },
  { keys: 'NumpadAdd', action: 'Increase quantity' },
  { keys: 'NumpadSubtract', action: 'Decrease quantity' },
  { keys: 'Esc', action: 'Close dialog + clear scan / selection help' },
  { keys: 'Scanner terminator', action: 'Enter / CR / LF / Tab / Space / F1 / F2 / F3 / F4 / F12' },
];

export default function KeyboardShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const tr = useT();
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle><T>Keyboard Shortcuts</T></DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          <T>Cashier shortcuts. Hold scanner prefix/suffix in scannerConfig storage keys.</T>
        </Typography>
        <Paper variant="outlined">
          <Table size="small">
            <TableHead>
              <TableRow><TableCell><T>Keys</T></TableCell><TableCell><T>Action</T></TableCell></TableRow>
            </TableHead>
            <TableBody>
              {SHORTCUTS.map((shortcut) => (
                <TableRow key={shortcut.keys}>
                  <TableCell sx={{ whiteSpace: 'nowrap' }}>{shortcut.keys}</TableCell>
                  <TableCell>{tr(shortcut.action)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Paper>
      </DialogContent>
      <DialogActions><Button onClick={onClose}><T>Close</T></Button></DialogActions>
    </Dialog>
  );
}
