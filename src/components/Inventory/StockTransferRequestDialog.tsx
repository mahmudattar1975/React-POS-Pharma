import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, IconButton,
  MenuItem, Select, Stack, TextField, Typography,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import AddIcon from '@mui/icons-material/Add';
import { createStockTransfer } from '../../api/stockTransferApi';
import type { StockTransferLineInput } from '../../types/stockTransfer';
import { useBranchBatches, useCurrentBranchId } from '../../store/branchSelectors';
import { useCatalogStore } from '../../store/catalogStore';
import type { Branch } from '../../types/branch';
import { T, useT } from '../../i18n';

interface Props {
  open: boolean;
  branches: Branch[];
  onClose: () => void;
  onCreated: () => void;
}

interface DraftLine {
  key: string;
  batchKey: string;
  qty: string;
}

let nextKey = 1;
function newLine(): DraftLine {
  return { key: `line-${nextKey++}`, batchKey: '', qty: '1' };
}

// Phase 5.4: open a transfer request from THIS terminal's branch (the source) to another branch. The
// source branch is never chosen here - the server takes it from the verified tenant, so a cashier
// cannot move stock out of a branch they are not standing in.
export default function StockTransferRequestDialog({ open, branches, onClose, onCreated }: Props) {
  const tr = useT();
  const currentBranchId = useCurrentBranchId();
  const batches = useBranchBatches();
  const itemById = useCatalogStore((s) => s.itemById);
  const destinations = useMemo(
    () => branches.filter((branch) => branch.isActive && branch.id !== currentBranchId),
    [branches, currentBranchId],
  );

  const [toBranchId, setToBranchId] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([newLine()]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const batchOptions = useMemo(
    () =>
      batches
        .filter((batch) => batch.qtyOnHand > 0)
        .map((batch) => {
          const item = itemById(batch.itemId);
          return {
            key: `${batch.itemId}::${batch.batchNo}`,
            batch,
            item,
            label: `${item?.nameEn ?? batch.itemId} · ${batch.batchNo} (${batch.qtyOnHand})`,
          };
        }),
    [batches, itemById],
  );
  const optionByKey = useMemo(
    () => new Map(batchOptions.map((option) => [option.key, option])),
    [batchOptions],
  );

  function reset() {
    setToBranchId('');
    setNotes('');
    setLines([newLine()]);
    setError(null);
    setSaving(false);
  }

  function close() {
    reset();
    onClose();
  }

  function updateLine(key: string, patch: Partial<DraftLine>) {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  }

  async function submit() {
    setError(null);
    if (!toBranchId) {
      setError(tr('Choose the destination branch.'));
      return;
    }

    const payloadLines: StockTransferLineInput[] = [];
    const seen = new Set<string>();
    for (const line of lines) {
      const option = optionByKey.get(line.batchKey);
      if (!option) {
        setError(tr('Choose a batch for every line.'));
        return;
      }
      const qty = Math.trunc(Number(line.qty));
      if (!Number.isFinite(qty) || qty <= 0) {
        setError(tr('Every quantity must be a positive whole number.'));
        return;
      }
      if (qty > option.batch.qtyOnHand) {
        setError(tr('A line exceeds the stock on hand for its batch.'));
        return;
      }
      if (seen.has(line.batchKey)) {
        setError(tr('The same item/batch appears twice; combine it into one line.'));
        return;
      }
      seen.add(line.batchKey);
      payloadLines.push({
        itemId: option.batch.itemId,
        itemNameEn: option.item?.nameEn ?? '',
        itemNameAr: option.item?.nameAr ?? '',
        batchNo: option.batch.batchNo,
        qty,
        unitCost: option.batch.costPrice,
      });
    }

    setSaving(true);
    try {
      await createStockTransfer({
        id: `trf-${crypto.randomUUID()}`,
        toBranchId,
        notes: notes.trim() || null,
        lines: payloadLines,
      });
      reset();
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle><T>Request Stock Transfer</T></DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            <T>Stock leaves this branch and moves to the destination once an administrator approves the request.</T>
          </Typography>

          <TextField
            select
            size="small"
            label={tr('Destination branch')}
            value={toBranchId}
            onChange={(e) => setToBranchId(e.target.value)}
            fullWidth
          >
            {destinations.map((branch) => (
              <MenuItem key={branch.id} value={branch.id}>
                {branch.code} — {branch.nameEn}
              </MenuItem>
            ))}
          </TextField>

          <Box>
            <Typography variant="subtitle2" sx={{ mb: 1 }}><T>Lines</T></Typography>
            <Stack spacing={1.5}>
              {lines.map((line) => (
                <Box key={line.key} sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>
                  <Select
                    size="small"
                    displayEmpty
                    value={line.batchKey}
                    onChange={(e) => updateLine(line.key, { batchKey: e.target.value })}
                    sx={{ flex: 1, minWidth: 0 }}
                  >
                    <MenuItem value="" disabled><em>{tr('Choose an item and batch')}</em></MenuItem>
                    {batchOptions.map((option) => (
                      <MenuItem key={option.key} value={option.key}>{option.label}</MenuItem>
                    ))}
                  </Select>
                  <TextField
                    size="small"
                    type="number"
                    label={tr('Qty')}
                    value={line.qty}
                    onChange={(e) => updateLine(line.key, { qty: e.target.value })}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: 1, step: 1 } }}
                    sx={{ width: 100 }}
                  />
                  <IconButton
                    aria-label={tr('Remove line')}
                    onClick={() => setLines((current) => (current.length > 1 ? current.filter((row) => row.key !== line.key) : current))}
                    disabled={lines.length === 1}
                  >
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </Box>
              ))}
            </Stack>
            <Button
              size="small"
              startIcon={<AddIcon />}
              onClick={() => setLines((current) => [...current, newLine()])}
              sx={{ mt: 1 }}
            >
              <T>Add line</T>
            </Button>
          </Box>

          <TextField
            size="small"
            label={tr('Notes')}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            multiline
            minRows={2}
            fullWidth
          />

          {error && <Alert severity="error">{error}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={close} disabled={saving}><T>Cancel</T></Button>
        <Button variant="contained" onClick={submit} disabled={saving}>
          {saving ? <T>Saving…</T> : <T>Submit request</T>}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
