// "Save invoice" menu for a posted purchase invoice: Excel / CSV download the document's
// lines as a spreadsheet, PDF opens the existing A4 print view (browser saves as PDF). Used
// from the history row (beside view/edit) and from the preview dialog footer.
import { useState, type ReactElement } from 'react';
import { IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import type { PurchaseInvoice } from '../../types/purchasing';
import { downloadPurchaseCsv, downloadPurchaseExcel } from '../../utils/purchaseExport';
import { alertWithSound } from '../../utils/alertSound';
import { T, useT } from '../../i18n';

interface Props {
  invoice: PurchaseInvoice;
  // PDF goes through the caller's A4 document (printing state owns the portal print area).
  onPdf: (invoice: PurchaseInvoice) => void;
  // Button rendering for the preview footer; defaults to the small icon button of the row.
  renderButton?: (open: (anchor: HTMLElement) => void) => ReactElement;
}

export default function ExportPurchaseInvoiceMenu({ invoice, onPdf, renderButton }: Props) {
  const tr = useT();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose(kind: 'excel' | 'csv' | 'pdf') {
    setAnchorEl(null);
    if (kind === 'pdf') {
      onPdf(invoice);
      return;
    }
    setBusy(true);
    try {
      if (kind === 'excel') await downloadPurchaseExcel(invoice);
      else downloadPurchaseCsv(invoice);
    } catch {
      alertWithSound(tr('Could not export the invoice file.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {renderButton ? (
        renderButton((anchor) => setAnchorEl(anchor))
      ) : (
        <Tooltip title={tr('Save / export invoice')}>
          <IconButton
            size="small"
            color="success"
            disabled={busy}
            onClick={(e) => setAnchorEl(e.currentTarget)}
            aria-label={tr('Save / export invoice')}
          >
            <SaveOutlinedIcon fontSize="small" />
          </IconButton>
        </Tooltip>
      )}
      <Menu anchorEl={anchorEl} open={!!anchorEl} onClose={() => setAnchorEl(null)}>
        <MenuItem disabled={busy} onClick={() => void choose('excel')}>
          <ListItemIcon><TableChartOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText><T>Excel (.xlsx)</T></ListItemText>
        </MenuItem>
        <MenuItem disabled={busy} onClick={() => void choose('csv')}>
          <ListItemIcon><DescriptionOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText><T>CSV (.csv)</T></ListItemText>
        </MenuItem>
        <MenuItem disabled={busy} onClick={() => void choose('pdf')}>
          <ListItemIcon><PictureAsPdfOutlinedIcon fontSize="small" /></ListItemIcon>
          <ListItemText><T>PDF (print)</T></ListItemText>
        </MenuItem>
      </Menu>
    </>
  );
}
