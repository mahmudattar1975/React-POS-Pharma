import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, CircularProgress, FormControl, InputLabel, MenuItem, Paper, Select,
  Stack, Table, TableBody, TableCell, TableHead, TableRow, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import {
  approveStockTransfer, cancelStockTransfer, listStockTransfers, rejectStockTransfer,
} from '../../api/stockTransferApi';
import { getBranches } from '../../api/branchApi';
import type { Branch } from '../../types/branch';
import type { StockTransfer, StockTransferStatus } from '../../types/stockTransfer';
import { useAuthStore } from '../../store/authStore';
import { useCurrentBranchId } from '../../store/branchSelectors';
import { formatQty } from '../../utils/format';
import StockTransferRequestDialog from './StockTransferRequestDialog';
import { T, useT } from '../../i18n';

const STATUS_COLOR: Record<StockTransferStatus, 'default' | 'warning' | 'success' | 'error'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'error',
  cancelled: 'default',
};

// Status values are stored lowercase; translation keys are the human-facing strings.
const STATUS_LABEL: Record<StockTransferStatus, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

// Phase 5.4 (Governance §14): the shared stock-transfer ledger. Requests originate on the source
// branch's terminal; an administrator decides them here. The list is a server read, so this page -
// like the central branch report - needs the server and does not work offline.
export default function StockTransfersPage() {
  const tr = useT();
  const isAdmin = useAuthStore((s) => s.session?.isAdmin === true);
  const currentBranchId = useCurrentBranchId();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [status, setStatus] = useState<StockTransferStatus | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const branchLabel = useMemo(() => {
    const map = new Map(branches.map((branch) => [branch.id, `${branch.code} — ${branch.nameEn}`]));
    return (branchId: string) => map.get(branchId) ?? branchId;
  }, [branches]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await listStockTransfers(status);
      setTransfers(rows);
      setError(null);
    } catch (err) {
      setTransfers([]);
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [status]);

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- load() flips the loading flag, then awaits the server.
    void load();
  }, [load]);

  useEffect(() => {
    getBranches()
      .then((result) => setBranches(result.branches))
      .catch(() => {
        // Branch names are cosmetic here; ids still render if the picker cannot load.
      });
  }, []);

  async function decide(id: string, action: 'approve' | 'reject' | 'cancel') {
    setBusyId(id);
    setError(null);
    try {
      if (action === 'approve') await approveStockTransfer(id);
      else if (action === 'reject') await rejectStockTransfer(id);
      else await cancelStockTransfer(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mb: 0.5 }}>
        <Box
          sx={{
            display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: 1.5,
            color: '#6a1b9a', bgcolor: '#6a1b9a14', flex: '0 0 auto',
          }}
        >
          <SwapHorizIcon fontSize="small" />
        </Box>
        <Box>
          <Typography variant="h5" sx={{ fontWeight: 700, lineHeight: 1.2 }}>
            <T>Stock Transfers</T>
          </Typography>
          <Typography variant="caption" color="text.secondary">
            <T>Inter-branch transfer requests, approved centrally in the shared SQL ledger</T>
          </Typography>
        </Box>
        <Box sx={{ flex: 1 }} />
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialogOpen(true)}>
          <T>Request transfer</T>
        </Button>
      </Box>

      <Stack direction="row" spacing={2} sx={{ alignItems: 'center', my: 2 }}>
        <FormControl size="small" sx={{ minWidth: 180 }}>
          <InputLabel id="transfer-status"><T>Status</T></InputLabel>
          <Select
            labelId="transfer-status"
            label={tr('Status')}
            value={status}
            onChange={(e) => setStatus(e.target.value as StockTransferStatus | 'all')}
          >
            <MenuItem value="all"><T>All</T></MenuItem>
            <MenuItem value="pending"><T>Pending</T></MenuItem>
            <MenuItem value="approved"><T>Approved</T></MenuItem>
            <MenuItem value="rejected"><T>Rejected</T></MenuItem>
            <MenuItem value="cancelled"><T>Cancelled</T></MenuItem>
          </Select>
        </FormControl>
        {loading && <CircularProgress size={22} />}
      </Stack>

      {error && <Alert severity="warning" sx={{ mb: 2 }}>{error}</Alert>}

      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Transfer</T></TableCell>
              <TableCell><T>From</T></TableCell>
              <TableCell><T>To</T></TableCell>
              <TableCell align="right"><T>Lines</T></TableCell>
              <TableCell align="right"><T>Units</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell><T>Requested by</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {!loading && transfers.length === 0 && (
              <TableRow>
                <TableCell colSpan={8}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No stock transfers for this filter.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {transfers.map((transfer) => {
              const pending = transfer.status === 'pending';
              const canCancel = pending && (isAdmin || transfer.fromBranchId === currentBranchId);
              return (
                <TableRow key={transfer.id} hover>
                  <TableCell>
                    <Typography variant="body2" sx={{ fontWeight: 700 }}>{transfer.transferNo}</Typography>
                    {transfer.notes && (
                      <Typography variant="caption" color="text.secondary">{transfer.notes}</Typography>
                    )}
                  </TableCell>
                  <TableCell>{branchLabel(transfer.fromBranchId)}</TableCell>
                  <TableCell>{branchLabel(transfer.toBranchId)}</TableCell>
                  <TableCell align="right">{formatQty(transfer.lineCount ?? 0)}</TableCell>
                  <TableCell align="right">{formatQty(transfer.totalQty ?? 0)}</TableCell>
                  <TableCell>
                    <Chip size="small" label={tr(STATUS_LABEL[transfer.status])} color={STATUS_COLOR[transfer.status]} variant="outlined" />
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">{transfer.requestedBy ?? '—'}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {new Date(transfer.requestedAt).toLocaleString()}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
                      {pending && isAdmin && (
                        <>
                          <Button
                            size="small"
                            variant="contained"
                            disabled={busyId === transfer.id}
                            onClick={() => decide(transfer.id, 'approve')}
                          >
                            <T>Approve</T>
                          </Button>
                          <Button
                            size="small"
                            color="error"
                            disabled={busyId === transfer.id}
                            onClick={() => decide(transfer.id, 'reject')}
                          >
                            <T>Reject</T>
                          </Button>
                        </>
                      )}
                      {canCancel && (
                        <Button
                          size="small"
                          disabled={busyId === transfer.id}
                          onClick={() => decide(transfer.id, 'cancel')}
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

      <StockTransferRequestDialog
        open={dialogOpen}
        branches={branches}
        onClose={() => setDialogOpen(false)}
        onCreated={() => {
          setDialogOpen(false);
          void load();
        }}
      />
    </Box>
  );
}
