// Printable credit-note surface for a posted sales return (the PDF target of its export
// menu). Follows the portal print pattern: only this area prints, at A4.
import { createPortal } from 'react-dom';
import { Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Divider, Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography } from '@mui/material';
import PrintIcon from '@mui/icons-material/Print';
import type { ReturnHeader } from '../../types/sales';
import { useSettingsStore } from '../../store/settingsStore';
import { formatMoney, formatQty } from '../../utils/format';
import { T } from '../../i18n';

interface Props {
  open: boolean;
  ret: ReturnHeader | null;
  onClose: () => void;
}

export default function SalesReturnPrintView({ open, ret, onClose }: Props) {
  const settings = useSettingsStore((s) => s.settings);
  if (!ret) return null;

  const body = (
    <Box id="sales-return-print-area" sx={{ p: 2, bgcolor: '#fff', color: '#000', fontFamily: 'monospace' }}>
      <Typography sx={{ fontSize: 16, fontWeight: 700 }}>{settings.storeNameEn}</Typography>
      <Typography sx={{ fontSize: 11 }}>{settings.storeNameAr} · {settings.address}</Typography>
      <Divider sx={{ my: 1.5 }} />
      <Typography sx={{ fontSize: 14, fontWeight: 700 }}><T>Credit note / إشعار دائن</T> — {ret.returnNo}</Typography>
      <Typography sx={{ fontSize: 11 }}>
        <T>Original invoice</T>: {ret.originalInvoiceNo} · {new Date(ret.date).toLocaleString()}
      </Typography>
      {ret.reason && <Typography sx={{ fontSize: 11 }}><T>Reason</T>: {ret.reason}</Typography>}
      <Table size="small" sx={{ mt: 1 }}>
        <TableHead>
          <TableRow>
            <TableCell><T>Item</T></TableCell>
            <TableCell align="right"><T>Qty</T></TableCell>
            <TableCell align="right"><T>Refund (SAR)</T></TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {ret.lines.map((line) => (
            <TableRow key={line.saleLineId}>
              <TableCell>{line.itemNameEn}</TableCell>
              <TableCell align="right">{formatQty(line.qty)}</TableCell>
              <TableCell align="right">{formatMoney(line.refundAmount)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <Divider sx={{ my: 1 }} />
      <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
        <Typography sx={{ fontWeight: 700 }}><T>Total refund (SAR)</T></Typography>
        <Typography sx={{ fontWeight: 700 }}>{formatMoney(ret.totalRefund)}</Typography>
      </Stack>
    </Box>
  );

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md">
      <style>{`
        @page { size: A4; margin: 12mm; }
        @media print {
          body > * { display: none !important; }
          body > #sales-return-print-root { display: block !important; }
          #sales-return-print-root, #sales-return-print-root * { display: revert !important; }
          #sales-return-print-root { position: absolute; left: 0; top: 0; margin: 0; padding: 0; background: #fff; color: #000; }
          html, body { margin: 0; padding: 0; min-height: 0; height: auto; overflow: hidden; }
        }`}</style>
      {typeof document !== 'undefined' ? createPortal(<div id="sales-return-print-root">{body}</div>, document.body) : null}
      <DialogTitle><T>Credit note</T> — {ret.returnNo}</DialogTitle>
      <DialogContent dividers>{body}</DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button variant="outlined" startIcon={<PrintIcon />} onClick={() => window.print()}><T>Print A4</T></Button>
        <Button onClick={onClose}><T>Close</T></Button>
      </DialogActions>
    </Dialog>
  );
}
