// Insurance claim report (المرحلة 1 من خارطة الطريق).
//
// Rows are derived from SAVED sales (utils/insuranceClaims.ts buildInsuranceClaimRows) - one per
// insurance payment leg, frozen at sale time - so re-pricing an item or renaming an insurer later
// can never rewrite an issued claim. The workflow (submitted/reported/paid/variance/reconciled)
// is persisted locally per claimId; there is no insurer portal integration yet, so submitting is a
// recorded acknowledgement the accountant confirms after sending the file, and reconciling records
// what the insurer actually reported and paid (with a variance flag on any short-pay).
import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import GridOnIcon from '@mui/icons-material/GridOn';
import HealthAndSafetyOutlinedIcon from '@mui/icons-material/HealthAndSafetyOutlined';
import PageHeader from '../common/PageHeader';
import { useBranchSales } from '../../store/branchSelectors';
import { useCostCenterStore } from '../../store/costCenterStore';
import { useInsuranceClaimsStore } from '../../store/insuranceClaimsStore';
import {
  buildInsuranceClaimRows, insuranceClaimMonths, insuranceClaimsToAoa, insuranceClaimsToCsv,
  insuranceCompanies, summariseInsuranceClaims,
} from '../../utils/insuranceClaims';
import { formatMoney } from '../../utils/format';
import type { InsuranceClaimRow, InsuranceClaimStatus } from '../../types/insurance';
import InsuranceClaimReconcileDialog, { type InsuranceReconcileInput } from './InsuranceClaimReconcileDialog';

import { T, useT } from '../../i18n';

const STATUS_COLORS: Record<InsuranceClaimStatus, 'default' | 'primary' | 'success' | 'warning' | 'error'> = {
  pending: 'default',
  submitted: 'primary',
  reported: 'primary',
  paid: 'success',
  variance: 'warning',
  reconciled: 'success',
  cancelled: 'error',
};

const ALL_STATUSES: InsuranceClaimStatus[] = [
  'pending', 'submitted', 'reported', 'paid', 'variance', 'reconciled', 'cancelled',
];

export default function InsuranceClaimsPage() {
  const tr = useT();
  const invoices = useBranchSales();
  const centers = useCostCenterStore((s) => s.centers);
  const workflows = useInsuranceClaimsStore((s) => s.workflows);
  const setWorkflow = useInsuranceClaimsStore((s) => s.setWorkflow);
  const [month, setMonth] = useState('');
  const [branchId, setBranchId] = useState('');
  const [company, setCompany] = useState('');
  const [status, setStatus] = useState('');
  const [reconcileTarget, setReconcileTarget] = useState<InsuranceClaimRow | null>(null);
  const [notice, setNotice] = useState('');

  const branchNames = useMemo(
    () => Object.fromEntries(centers.map((c) => [c.id, c.nameEn || c.nameAr])),
    [centers],
  );
  const months = useMemo(() => insuranceClaimMonths(invoices), [invoices]);
  const companies = useMemo(() => insuranceCompanies(invoices), [invoices]);
  const rows = useMemo(
    () => buildInsuranceClaimRows(invoices, workflows, {
      month: month || undefined,
      branchId: branchId || undefined,
      company: company || undefined,
      status: (status || undefined) as InsuranceClaimStatus | undefined,
      branchNames,
    }),
    [invoices, workflows, month, branchId, company, status, branchNames],
  );
  const summary = useMemo(() => summariseInsuranceClaims(rows), [rows]);

  const nowIso = () => new Date().toISOString();

  function submitClaim(row: InsuranceClaimRow) {
    setWorkflow(row.claimId, {
      status: 'submitted',
      reportedAmount: row.reportedAmount,
      paidAmount: row.paidAmount,
      varianceReason: row.varianceReason,
      updatedAt: nowIso(),
    });
    setNotice(`Claim ${row.invoiceNo} marked submitted.`);
  }

  function cancelClaim(row: InsuranceClaimRow) {
    setWorkflow(row.claimId, {
      status: 'cancelled',
      reportedAmount: row.reportedAmount,
      paidAmount: row.paidAmount,
      varianceReason: row.varianceReason,
      updatedAt: nowIso(),
    });
    setNotice(`Claim ${row.invoiceNo} cancelled.`);
  }

  function reconcileClaim(input: InsuranceReconcileInput) {
    if (!reconcileTarget) return;
    const claim = reconcileTarget;
    const paid = input.paidAmount ?? input.reportedAmount;
    const isVariance = Math.abs(paid - claim.expectedAmount) > 0.01;
    setWorkflow(claim.claimId, {
      status: isVariance ? 'variance' : 'paid',
      reportedAmount: input.reportedAmount,
      paidAmount: paid,
      varianceReason: input.varianceReason,
      updatedAt: nowIso(),
    });
    setNotice(`Claim ${claim.invoiceNo} reconciled — status ${isVariance ? 'variance' : 'paid'}.`);
    setReconcileTarget(null);
  }

  function downloadCsv() {
    const csv = insuranceClaimsToCsv(rows);
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `insurance-claims-${month || 'all'}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }

  async function downloadExcel() {
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    const detail = XLSX.utils.aoa_to_sheet(insuranceClaimsToAoa(rows));
    detail['!cols'] = [
      { wch: 14 }, { wch: 12 }, { wch: 20 }, { wch: 20 }, { wch: 16 },
      { wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 14 }, { wch: 12 }, { wch: 24 },
    ];
    XLSX.utils.book_append_sheet(workbook, detail, 'Claims');
    const byCompany = XLSX.utils.aoa_to_sheet([
      ['Insurance Company', 'Claims', 'Expected Amount', 'Paid Amount'],
      ...summary.byCompany.map((c) => [c.company, c.claims, c.expectedAmount, c.paidAmount]),
    ]);
    byCompany['!cols'] = [{ wch: 24 }, { wch: 10 }, { wch: 16 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(workbook, byCompany, 'By company');
    XLSX.writeFile(workbook, `insurance-claims-${month || 'all'}.xlsx`);
  }

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<HealthAndSafetyOutlinedIcon fontSize="small" />}
        iconColor="#00695c"
        title={<T>Insurance claims</T>}
        subtitle={<T>One claim per insurance payment leg, from the issued invoice — workflow state is recorded separately and never rewrites the sale</T>}
      >
        <Button variant="outlined" startIcon={<DownloadIcon />} onClick={downloadCsv} disabled={rows.length === 0}>
          <T>CSV</T>
        </Button>
        <Button variant="outlined" startIcon={<GridOnIcon />} onClick={downloadExcel} disabled={rows.length === 0}>
          <T>Excel</T>
        </Button>
      </PageHeader>

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mb: 2 }}>
        <Chip size="small" variant="outlined" label={`${summary.claims} claims`} />
        <Chip size="small" variant="outlined" color="primary" label={`${summary.invoices} invoices`} />
        <Chip size="small" variant="outlined" color="success" label={`Expected SAR ${formatMoney(summary.expectedAmount)}`} />
        <Chip size="small" variant="outlined" color="success" label={`Paid SAR ${formatMoney(summary.paidAmount)}`} />
        <Chip
          size="small"
          variant="outlined"
          color={summary.outstandingAmount > 0 ? 'warning' : 'default'}
          label={`Outstanding SAR ${formatMoney(summary.outstandingAmount)}`}
        />
        {(summary.byStatus.pending ?? 0) > 0 && (
          <Chip size="small" variant="filled" color="warning" label={`${summary.byStatus.pending} pending`} />
        )}
      </Stack>

      {notice && (
        <Alert severity="success" onClose={() => setNotice('')} sx={{ mb: 2 }}>
          {notice}
        </Alert>
      )}

      <Alert severity="info" sx={{ mb: 2 }}>
        <T>No insurer portal is connected yet: mark a claim submitted after sending its file, then reconcile what the insurer reported and paid.</T>
      </Alert>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ mb: 2, flexWrap: 'wrap' }}>
        <TextField
          select
          size="small"
          label={tr('Claim month')}
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          sx={{ minWidth: 180 }}
        >
          <MenuItem value=""><T>All months</T></MenuItem>
          {months.map((m) => <MenuItem key={m} value={m}>{m}</MenuItem>)}
        </TextField>
        <TextField
          select
          size="small"
          label={tr('Branch')}
          value={branchId}
          onChange={(e) => setBranchId(e.target.value)}
          sx={{ minWidth: 220 }}
        >
          <MenuItem value=""><T>All branches</T></MenuItem>
          {centers.map((c) => <MenuItem key={c.id} value={c.id}>{c.nameEn || c.nameAr}</MenuItem>)}
        </TextField>
        <TextField
          select
          size="small"
          label={tr('Insurance company')}
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value=""><T>All companies</T></MenuItem>
          {companies.map((c) => <MenuItem key={c} value={c}>{c}</MenuItem>)}
        </TextField>
        <TextField
          select
          size="small"
          label={tr('Status')}
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value=""><T>All statuses</T></MenuItem>
          {ALL_STATUSES.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
        </TextField>
      </Stack>

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Invoice / date</T></TableCell>
              <TableCell><T>Insurance company</T></TableCell>
              <TableCell><T>Customer</T></TableCell>
              <TableCell align="right"><T>Expected</T></TableCell>
              <TableCell align="right"><T>Reported</T></TableCell>
              <TableCell align="right"><T>Paid</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={8}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No insurance claims in this view yet. Complete an insurance sale from the POS to see it here.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {rows.map((row) => (
              <TableRow key={row.claimId} hover>
                <TableCell>
                  <Typography variant="body2">{row.invoiceNo}</Typography>
                  <Typography variant="caption" color="text.secondary">{row.invoiceDate.slice(0, 10)} · {row.branchName}</Typography>
                </TableCell>
                <TableCell>
                  <Typography variant="body2">{row.insuranceCompany}</Typography>
                  <Typography variant="caption" color="text.secondary">{row.approvalCode || tr('No approval code')}</Typography>
                </TableCell>
                <TableCell>
                  <Typography variant="body2">{row.customerName || '—'}</Typography>
                  <Typography variant="caption" color="text.secondary">{row.cashierName}</Typography>
                </TableCell>
                <TableCell align="right">{formatMoney(row.expectedAmount)}</TableCell>
                <TableCell align="right">{row.reportedAmount == null ? '—' : formatMoney(row.reportedAmount)}</TableCell>
                <TableCell align="right">{row.paidAmount == null ? '—' : formatMoney(row.paidAmount)}</TableCell>
                <TableCell>
                  <Chip size="small" variant="outlined" color={STATUS_COLORS[row.status]} label={row.status} />
                  {row.varianceReason && (
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {row.varianceReason}
                    </Typography>
                  )}
                </TableCell>
                <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                  {row.status === 'pending' && (
                    <Button size="small" onClick={() => submitClaim(row)}>
                      <T>Submit</T>
                    </Button>
                  )}
                  {['submitted', 'reported', 'variance'].includes(row.status) && (
                    <Button size="small" onClick={() => setReconcileTarget(row)}>
                      <T>Reconcile</T>
                    </Button>
                  )}
                  {['pending', 'submitted', 'reported'].includes(row.status) && (
                    <Button size="small" color="error" onClick={() => cancelClaim(row)}>
                      <T>Cancel</T>
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>

      {reconcileTarget && (
        <InsuranceClaimReconcileDialog
          key={reconcileTarget.claimId}
          claim={reconcileTarget}
          busy={false}
          onClose={() => setReconcileTarget(null)}
          onConfirm={reconcileClaim}
        />
      )}
    </Box>
  );
}
