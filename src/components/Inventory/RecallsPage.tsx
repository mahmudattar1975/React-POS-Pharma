// SFDA recall register: log a recall notice, hold the matching stock immediately, and list
// every issued sale that dispensed from the recalled item/batch so patients can be contacted.
// Closing a recall releases the holds; returned/destroyed stock stays in its own flows.
import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Paper, Stack,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import BlockOutlinedIcon from '@mui/icons-material/BlockOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import PageHeader from '../common/PageHeader';
import { useBranchSales } from '../../store/branchSelectors';
import { useCatalogStore } from '../../store/catalogStore';
import { useRecallStore } from '../../store/recallStore';
import { useAuthStore } from '../../store/authStore';
import { useCustomerStore } from '../../store/customerStore';
import { affectedSalesForRecall, type Recall } from '../../types/recall';
import { itemCodes } from '../../utils/itemMaster';
import { formatQty } from '../../utils/format';

import { T, useT } from '../../i18n';

export default function RecallsPage() {
  const tr = useT();
  const recalls = useRecallStore((s) => s.recalls);
  const createRecall = useRecallStore((s) => s.createRecall);
  const closeRecall = useRecallStore((s) => s.closeRecall);
  const items = useCatalogStore((s) => s.items);
  const batches = useCatalogStore((s) => s.batches);
  const invoices = useBranchSales();
  const customers = useCustomerStore((s) => s.customers);
  const currentUser = useAuthStore((s) => s.session?.fullName || s.session?.username || 'Cashier');

  const [createOpen, setCreateOpen] = useState(false);
  const [referenceNo, setReferenceNo] = useState('');
  const [itemQuery, setItemQuery] = useState('');
  const [selectedItemId, setSelectedItemId] = useState('');
  const [batchNo, setBatchNo] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Recall | null>(null);
  const [notice, setNotice] = useState('');

  const itemSuggestions = useMemo(() => {
    const q = itemQuery.trim().toLowerCase();
    if (!q) return [];
    return items.filter((i) =>
      i.nameEn.toLowerCase().includes(q)
      || i.nameAr.includes(q)
      || itemCodes(i).some((c) => c.toLowerCase().includes(q))
      || (i.itemCode ?? '').toLowerCase().includes(q))
      .slice(0, 8);
  }, [items, itemQuery]);

  const selectedItem = items.find((i) => i.id === selectedItemId) ?? null;
  const itemBatches = useMemo(
    () => (selectedItemId ? batches.filter((b) => b.itemId === selectedItemId && b.qtyOnHand > 0) : []),
    [batches, selectedItemId],
  );

  const affectedByRecall = useMemo(() => {
    const map = new Map<string, ReturnType<typeof affectedSalesForRecall>>();
    for (const recall of recalls) map.set(recall.id, affectedSalesForRecall(recall, invoices));
    return map;
  }, [recalls, invoices]);

  const phoneOf = (customerId?: string) => customers.find((c) => c.id === customerId)?.phone ?? '';

  function submitRecall() {
    if (!referenceNo.trim()) { setError(tr('Enter the recall reference number.')); return; }
    if (!selectedItemId) { setError(tr('Choose the recalled item.')); return; }
    if (!reason.trim()) { setError(tr('Enter the recall reason.')); return; }
    const recall = createRecall({
      referenceNo,
      itemId: selectedItemId,
      batchNo: batchNo.trim() || undefined,
      reason,
      createdBy: currentUser,
    });
    setNotice(`${tr('Recall activated')} — ${recall.id} (${recall.referenceNo})`);
    setCreateOpen(false);
    setReferenceNo(''); setItemQuery(''); setSelectedItemId(''); setBatchNo(''); setReason(''); setError(null);
  }

  const viewingAffected = viewing ? (affectedByRecall.get(viewing.id) ?? []) : [];

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<BlockOutlinedIcon fontSize="small" />}
        iconColor="#c62828"
        title={<T>Product recalls</T>}
        subtitle={<T>Activating a recall quarantines the matching stock immediately; affected sales list every patient who received it</T>}
      >
        <Button variant="contained" color="error" startIcon={<AddIcon />} onClick={() => { setError(null); setCreateOpen(true); }}>
          <T>New recall</T>
        </Button>
      </PageHeader>

      {notice && (
        <Alert severity="success" onClose={() => setNotice('')} sx={{ mb: 2 }}>
          {notice}
        </Alert>
      )}

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Reference</T></TableCell>
              <TableCell><T>Item</T></TableCell>
              <TableCell><T>Batch</T></TableCell>
              <TableCell><T>Reason</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Affected sales</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {recalls.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No recalls recorded. Log an SFDA recall notice here when one arrives.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {recalls.map((recall) => {
              const affected = affectedByRecall.get(recall.id) ?? [];
              const stillOut = affected.reduce((s, a) => s + a.netQty, 0);
              return (
                <TableRow key={recall.id} hover>
                  <TableCell>
                    <Typography variant="body2">{recall.referenceNo}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      {recall.id} · {recall.createdAt.slice(0, 10)} · {recall.createdBy}
                    </Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">{recall.itemNameEn}</Typography>
                    <Typography variant="caption" color="text.secondary">{recall.itemNameAr}</Typography>
                  </TableCell>
                  <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{recall.batchNo ?? tr('All batches')}</TableCell>
                  <TableCell>{recall.reason}</TableCell>
                  <TableCell>
                    <Chip
                      size="small"
                      variant="outlined"
                      color={recall.status === 'active' ? 'error' : 'default'}
                      label={recall.status}
                    />
                  </TableCell>
                  <TableCell align="right">
                    {affected.length} · {formatQty(stillOut)} {tr('still out')}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    <IconButton
                      size="small"
                      aria-label={`${tr('View affected sales')} ${recall.referenceNo}`}
                      title={tr('Affected sales')}
                      onClick={() => setViewing(recall)}
                    >
                      <VisibilityOutlinedIcon fontSize="small" />
                    </IconButton>
                    {recall.status === 'active' && (
                      <Button
                        size="small"
                        color="error"
                        onClick={() => {
                          closeRecall(recall.id, currentUser);
                          setNotice(`${tr('Recall closed')} — ${recall.id}`);
                        }}
                      >
                        <T>Close recall</T>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>

      <Dialog open={createOpen} onClose={() => setCreateOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle><T>New recall</T></DialogTitle>
        <DialogContent>
          {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            <TextField
              label={tr('Recall reference no.')}
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
              size="small"
              required
              fullWidth
            />
            <TextField
              label={tr('Item (name / barcode / ITM code)')}
              value={itemQuery}
              onChange={(e) => { setItemQuery(e.target.value); setSelectedItemId(''); }}
              size="small"
              fullWidth
            />
            {itemSuggestions.length > 0 && !selectedItemId && (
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
            {selectedItem && (
              <Alert severity="warning">
                {tr('Recalled item')}: {selectedItem.nameEn}
              </Alert>
            )}
            <TextField
              select
              label={tr('Batch (optional — blank = all batches)')}
              value={batchNo}
              onChange={(e) => setBatchNo(e.target.value)}
              size="small"
              fullWidth
            >
              <MenuItem value=""><T>All batches</T></MenuItem>
              {itemBatches.map((b) => (
                <MenuItem key={b.id} value={b.batchNo}>
                  {b.batchNo} · {b.expiryDate ?? '—'} · {b.qtyOnHand}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label={tr('Reason')}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              size="small"
              required
              multiline
              rows={2}
              placeholder={tr('e.g. SFDA recall circular 2026/… — contamination risk')}
              fullWidth
            />
            <Typography variant="caption" color="text.secondary">
              <T>Matching on-hand batches are quarantined immediately and cannot be sold.</T>
            </Typography>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setCreateOpen(false)}><T>Cancel</T></Button>
          <Button variant="contained" color="error" onClick={submitRecall}>
            <T>Activate recall</T>
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog open={viewing !== null} onClose={() => setViewing(null)} fullWidth maxWidth="md">
        <DialogTitle>
          {tr('Affected sales')} — {viewing?.referenceNo}
        </DialogTitle>
        <DialogContent>
          {viewingAffected.length === 0 ? (
            <Typography color="text.secondary">
              <T>No issued sales dispensed this item/batch.</T>
            </Typography>
          ) : (
            <TableContainer component={Paper} variant="outlined">
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell><T>Invoice</T></TableCell>
                    <TableCell><T>Customer</T></TableCell>
                    <TableCell><T>Batch</T></TableCell>
                    <TableCell align="right"><T>Qty</T></TableCell>
                    <TableCell align="right"><T>Returned</T></TableCell>
                    <TableCell align="right"><T>Still out</T></TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {viewingAffected.map((row, i) => (
                    <TableRow key={`${row.invoiceNo}-${i}`} hover>
                      <TableCell>
                        <Typography variant="body2">{row.invoiceNo}</Typography>
                        <Typography variant="caption" color="text.secondary">{row.invoiceDate.slice(0, 10)}</Typography>
                      </TableCell>
                      <TableCell>
                        {row.customerName || tr('Walk-in customer')}
                        {phoneOf(row.customerId) && (
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                            {phoneOf(row.customerId)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ fontFamily: 'monospace', fontSize: 12 }}>{row.batchNo}</TableCell>
                      <TableCell align="right">{formatQty(row.qty)}</TableCell>
                      <TableCell align="right">{formatQty(row.returnedQty)}</TableCell>
                      <TableCell align="right" sx={{ fontWeight: row.netQty > 0 ? 700 : 400, color: row.netQty > 0 ? 'error.main' : 'text.secondary' }}>
                        {formatQty(row.netQty)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2.5 }}>
          <Button onClick={() => setViewing(null)}><T>Close</T></Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
