// Pharmacovigilance (التيقظ الدوائي): record adverse drug reactions reported at the counter
// and export them for the authority. Reports are evidence, not diagnoses - the wording is frozen
// as reported; corrections are new reports. No national ID is ever stored here.
import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, Paper, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DownloadIcon from '@mui/icons-material/Download';
import GridOnIcon from '@mui/icons-material/GridOn';
import MonitorHeartOutlinedIcon from '@mui/icons-material/MonitorHeartOutlined';
import PageHeader from '../common/PageHeader';
import { useAdrStore } from '../../store/adrStore';
import { useAuthStore } from '../../store/authStore';
import { useCatalogStore } from '../../store/catalogStore';
import { useBranchBatches } from '../../store/branchSelectors';
import { ADR_OUTCOME_LABELS, ADR_SEVERITY_LABELS, type AdrOutcome, type AdrSeverity } from '../../types/adr';
import { adrReportsToAoa, adrReportsToCsv, summariseAdrReports } from '../../utils/adr';
import { itemCodes } from '../../utils/itemMaster';

import { T, useT } from '../../i18n';

const SEVERITIES: AdrSeverity[] = ['mild', 'moderate', 'severe', 'life_threatening'];
const OUTCOMES: AdrOutcome[] = ['recovered', 'recovering', 'not_recovered', 'unknown'];

export default function AdrPage() {
  const tr = useT();
  const reports = useAdrStore((s) => s.reports);
  const addReport = useAdrStore((s) => s.addReport);
  const currentUser = useAuthStore((s) => s.session?.fullName || s.session?.username || 'Cashier');
  const items = useCatalogStore((s) => s.items);
  const batches = useBranchBatches();

  const [open, setOpen] = useState(false);
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('');
  const [patientSex, setPatientSex] = useState<'' | 'male' | 'female'>('');
  const [patientPhone, setPatientPhone] = useState('');
  const [itemQuery, setItemQuery] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [reaction, setReaction] = useState('');
  const [onsetDate, setOnsetDate] = useState('');
  const [severity, setSeverity] = useState<AdrSeverity>('moderate');
  const [outcome, setOutcome] = useState<AdrOutcome>('unknown');
  const [actionTaken, setActionTaken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const summary = useMemo(() => summariseAdrReports(reports), [reports]);

  const itemSuggestions = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q || selectedItemId) return [];
    return items.filter((i) =>
      i.nameEn.toLowerCase().includes(q)
      || i.nameAr.includes(q)
      || itemCodes(i).some((c) => c.toLowerCase().includes(q))
      || (i.itemCode ?? '').toLowerCase().includes(q))
      .slice(0, 8);
  }, [items, itemQuery, selectedItemId]);

  const selectedItem = items.find((i) => i.id === selectedItemId) ?? null;
  const itemBatches = useMemo(
    () => (selectedItemId ? batches.filter((b) => b.itemId === selectedItemId) : []),
    [batches, selectedItemId],
  );

  function resetForm() {
    setPatientName(''); setPatientAge(''); setPatientSex(''); setPatientPhone('');
    setItemQuery(''); setSelectedItemId(''); setBatchNo(''); setReaction('');
    setOnsetDate(''); setSeverity('moderate'); setOutcome('unknown'); setActionTaken(''); setError(null);
  }

  function submit() {
    if (!reaction.trim()) { setError(tr('Describe the reaction as reported.')); return; }
    if (!selectedItemId) { setError(tr('Choose the suspected drug.')); return; }
    const age = patientAge.trim() === '' ? undefined : Number(patientAge);
    if (age !== undefined && (!Number.isFinite(age) || age < 0 || age > 130)) {
      setError(tr('Enter a valid age.'));
      return;
    }
    const saved = addReport({
      patientName: patientName.trim() || undefined,
      patientAge: age,
      patientSex: patientSex || undefined,
      patientPhone: patientPhone.trim() || undefined,
      itemId: selectedItemId,
      itemNameEn: selectedItem?.nameEn ?? selectedItemId,
      itemNameAr: selectedItem?.nameAr,
      batchNo: batchNo.trim() || undefined,
      reaction: reaction.trim(),
      onsetDate: onsetDate || undefined,
      severity,
      outcome,
      actionTaken: actionTaken.trim() || undefined,
      reporterName: currentUser,
    });
    setNotice(`${tr('ADR report recorded')} — ${saved.id}`);
    setOpen(false);
    resetForm();
  }

  function downloadCsv() {
    const csv = adrReportsToCsv(reports);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'adr-reports.csv';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function downloadExcel() {
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet(adrReportsToAoa(reports));
    sheet['!cols'] = [
      { wch: 16 }, { wch: 16 }, { wch: 20 }, { wch: 6 }, { wch: 8 }, { wch: 14 },
      { wch: 26 }, { wch: 12 }, { wch: 40 }, { wch: 12 }, { wch: 16 }, { wch: 16 }, { wch: 24 }, { wch: 16 },
    ];
    XLSX.utils.book_append_sheet(workbook, sheet, 'ADR reports');
    XLSX.writeFile(workbook, 'adr-reports.xlsx');
  }

  const severityChip = (s: AdrSeverity) => (
    <Chip
      size="small"
      variant="outlined"
      color={s === 'life_threatening' || s === 'severe' ? 'error' : s === 'moderate' ? 'warning' : 'default'}
      label={tr(ADR_SEVERITY_LABELS[s])}
    />
  );

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<MonitorHeartOutlinedIcon fontSize="small" />}
        iconColor="#6a1b9a"
        title={<T>Pharmacovigilance (ADR)</T>}
        subtitle={<T>Adverse drug reactions reported at the counter — recorded as reported, then exported for the authority</T>}
      >
        <Button variant="outlined" startIcon={<DownloadIcon />} onClick={downloadCsv} disabled={reports.length === 0}>
          <T>CSV</T>
        </Button>
        <Button variant="outlined" startIcon={<GridOnIcon />} onClick={downloadExcel} disabled={reports.length === 0}>
          <T>Excel</T>
        </Button>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => { setError(null); setOpen(true); }}>
          <T>New ADR report</T>
        </Button>
      </PageHeader>

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mb: 2 }}>
        <Chip size="small" variant="outlined" label={`${summary.total} ${tr('reports')}`} />
        <Chip size="small" variant="outlined" color={summary.serious > 0 ? 'error' : 'default'} label={`${summary.serious} ${tr('serious')}`} />
        {Object.entries(summary.bySeverity).map(([s, n]) => (
          <Chip key={s} size="small" variant="outlined" label={`${tr(ADR_SEVERITY_LABELS[s as AdrSeverity])}: ${n}`} />
        ))}
      </Stack>

      {notice && (
        <Alert severity="success" onClose={() => setNotice('')} sx={{ mb: 2 }}>
          {notice}
        </Alert>
      )}

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Report</T></TableCell>
              <TableCell><T>Patient</T></TableCell>
              <TableCell><T>Suspected drug</T></TableCell>
              <TableCell><T>Reaction</T></TableCell>
              <TableCell><T>Severity</T></TableCell>
              <TableCell><T>Outcome</T></TableCell>
              <TableCell><T>Reported by</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {reports.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No ADR reports yet. Record the first reaction a patient reports.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {reports.map((r) => (
              <TableRow key={r.id} hover>
                <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>
                  {r.id}
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {r.createdAt.slice(0, 10)}
                  </Typography>
                </TableCell>
                <TableCell>
                  {r.patientName || tr('Anonymous')}
                  {(r.patientAge !== undefined || r.patientSex) && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {[r.patientAge !== undefined ? `${r.patientAge}` : '', r.patientSex ? tr(r.patientSex === 'male' ? 'Male' : 'Female') : ''].filter(Boolean).join(' · ')}
                    </Typography>
                  )}
                </TableCell>
                <TableCell>
                  {r.itemNameEn}
                  {r.batchNo && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {tr('Batch')} {r.batchNo}
                    </Typography>
                  )}
                </TableCell>
                <TableCell sx={{ maxWidth: 320 }}>{r.reaction}</TableCell>
                <TableCell>{severityChip(r.severity)}</TableCell>
                <TableCell>{tr(ADR_OUTCOME_LABELS[r.outcome])}</TableCell>
                <TableCell>{r.reporterName}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle><T>New ADR report</T></DialogTitle>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                label={tr('Patient name (optional)')}
                value={patientName}
                onChange={(e) => setPatientName(e.target.value)}
                size="small"
                fullWidth
              />
              <TextField
                label={tr('Age')}
                type="number"
                value={patientAge}
                onChange={(e) => setPatientAge(e.target.value)}
                size="small"
                slotProps={{ htmlInput: { min: 0, max: 130 } }}
                sx={{ width: 140 }}
              />
              <TextField
                select
                label={tr('Sex')}
                value={patientSex}
                onChange={(e) => setPatientSex(e.target.value as '' | 'male' | 'female')}
                size="small"
                sx={{ width: 140 }}
              >
                <MenuItem value=""><T>Unknown</T></MenuItem>
                <MenuItem value="male"><T>Male</T></MenuItem>
                <MenuItem value="female"><T>Female</T></MenuItem>
              </TextField>
            </Stack>
            <TextField
              label={tr('Phone (optional)')}
              value={patientPhone}
              onChange={(e) => setPatientPhone(e.target.value)}
              size="small"
              fullWidth
            />
            <TextField
              label={tr('Suspected drug (name / barcode / ITM code)')}
              value={itemQuery}
              onChange={(e) => { setItemQuery(e.target.value); setSelectedItemId(''); }}
              size="small"
              required
              fullWidth
            />
            {itemSuggestions.length > 0 && (
              <Stack spacing={0.5}>
                {itemSuggestions.map((item) => (
                  <Button
                    key={item.id}
                    variant="outlined"
                    onClick={() => { setSelectedItemId(item.id); setItemQuery(item.nameEn); }}
                    sx={{ justifyContent: 'flex-start', textTransform: 'none' }}
                  >
                    {item.nameEn} · {item.itemCode ?? item.barcode}
                  </Button>
                ))}
              </Stack>
            )}
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                select
                label={tr('Batch (optional)')}
                value={batchNo}
                onChange={(e) => setBatchNo(e.target.value)}
                size="small"
                fullWidth
              >
                <MenuItem value=""><T>Not sure / unknown</T></MenuItem>
                {itemBatches.map((b) => (
                  <MenuItem key={b.id} value={b.batchNo}>
                    {b.batchNo} · {b.expiryDate ?? '—'}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                label={tr('Reaction start date')}
                type="date"
                value={onsetDate}
                onChange={(e) => setOnsetDate(e.target.value)}
                size="small"
                slotProps={{ htmlInput: { max: new Date().toISOString().slice(0, 10) }, inputLabel: { shrink: true } }}
                fullWidth
              />
            </Stack>
            <TextField
              label={tr('Reaction (as reported)')}
              value={reaction}
              onChange={(e) => setReaction(e.target.value)}
              size="small"
              required
              multiline
              rows={3}
              placeholder={tr('e.g. Rash and itching on both arms started yesterday')}
              fullWidth
            />
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <TextField
                select
                label={tr('Severity')}
                value={severity}
                onChange={(e) => setSeverity(e.target.value as AdrSeverity)}
                size="small"
                fullWidth
              >
                {SEVERITIES.map((s) => <MenuItem key={s} value={s}>{tr(ADR_SEVERITY_LABELS[s])}</MenuItem>)}
              </TextField>
              <TextField
                select
                label={tr('Outcome')}
                value={outcome}
                onChange={(e) => setOutcome(e.target.value as AdrOutcome)}
                size="small"
                fullWidth
              >
                {OUTCOMES.map((o) => <MenuItem key={o} value={o}>{tr(ADR_OUTCOME_LABELS[o])}</MenuItem>)}
              </TextField>
            </Stack>
            <TextField
              label={tr('Action taken (optional)')}
              value={actionTaken}
              onChange={(e) => setActionTaken(e.target.value)}
              size="small"
              placeholder={tr('e.g. Drug stopped, referred to ER')}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setOpen(false)}><T>Cancel</T></Button>
          <Button variant="contained" color="primary" onClick={submit}>
            <T>Save report</T>
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
