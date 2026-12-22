// "Save / export" menu shared by every posted document (sales, sales returns, purchases,
// purchase returns): Excel/CSV download the document's lines, PDF opens the caller's own
// existing print view. The button is the small save icon used in the purchase history row;
// `renderButton` swaps it for a labelled footer button in preview dialogs.
import { useState, type ReactElement } from 'react';
import { IconButton, ListItemIcon, ListItemText, Menu, MenuItem, Tooltip } from '@mui/material';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import PictureAsPdfOutlinedIcon from '@mui/icons-material/PictureAsPdfOutlined';
import type { DocumentExport } from '../../utils/documentExport';
import { alertWithSound } from '../../utils/alertSound';
import { T, useT } from '../../i18n';

function csvCell(value: string | number): string {
  const text = String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function documentExportToCsv(exportDoc: DocumentExport): string {
  const header = exportDoc.headers.join(',');
  const body = exportDoc.rows.map((row) => exportDoc.headers.map((key) => csvCell(row[key] ?? '')).join(','));
  const footer = exportDoc.footer.map(([label, value]) => `${csvCell(label)},${csvCell(value)}`);
  return [header, ...body, '', ...footer].join('\n');
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function downloadDocumentCsv(exportDoc: DocumentExport): void {
  // BOM so Excel opens Arabic item names as UTF-8 instead of mojibake.
  const blob = new Blob([`\uFEFF${documentExportToCsv(exportDoc)}`], { type: 'text/csv;charset=utf-8' });
  downloadBlob(blob, `${exportDoc.fileBaseName}.csv`);
}

export async function downloadDocumentExcel(exportDoc: DocumentExport): Promise<void> {
  const XLSX = await import('xlsx');
  const sheet = XLSX.utils.json_to_sheet(exportDoc.rows, { header: exportDoc.headers });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, exportDoc.sheetName);
  const bytes = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  downloadBlob(
    new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `${exportDoc.fileBaseName}.xlsx`,
  );
}

interface Props {
  exportDoc: DocumentExport;
  // PDF goes through the caller's existing print view for this document kind.
  onPdf: () => void;
  renderButton?: (open: (anchor: HTMLElement) => void) => ReactElement;
}

export default function ExportDocumentMenu({ exportDoc, onPdf, renderButton }: Props) {
  const tr = useT();
  const [anchorEl, setAnchorEl] = useState<HTMLElement | null>(null);
  const [busy, setBusy] = useState(false);

  async function choose(kind: 'excel' | 'csv' | 'pdf') {
    setAnchorEl(null);
    if (kind === 'pdf') {
      onPdf();
      return;
    }
    setBusy(true);
    try {
      if (kind === 'excel') await downloadDocumentExcel(exportDoc);
      else downloadDocumentCsv(exportDoc);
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
