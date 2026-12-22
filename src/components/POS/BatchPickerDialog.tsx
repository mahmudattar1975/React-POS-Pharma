import { Dialog, DialogTitle, DialogContent, List, ListItemButton, ListItemText, Chip, Stack, Typography } from '@mui/material';
import type { Item, Batch } from '../../types/catalog';
import { isExpired, isNearExpiry } from '../../utils/fefo';
import { formatQty } from '../../utils/format';

import { T, useT } from '../../i18n';
interface Props {
  open: boolean;
  item: Item | null;
  batches: Batch[];
  // Expired rows are shown disabled, not hidden: the cashier can see why FEFO skipped a lot with
  // stock instead of wondering where it went. They are never passed to onPick.
  expiredBatches?: Batch[];
  // When a GS1 scan named a specific batch, highlight it so the cashier can confirm it while
  // still seeing the other sellable batches.
  scannedBatchId?: string;
  onPick: (batch: Batch) => void;
  onClose: () => void;
}

export default function BatchPickerDialog({ open, item, batches, expiredBatches = [], scannedBatchId, onPick, onClose }: Props) {
  const tr = useT();
  // Defensive filter: callers already split sellable/expired, but an older caller could still pass
  // an expired row in `batches`. The dialog must never render it as clickable.
  const all = [...batches, ...expiredBatches];
  const available = all.filter((b) => !isExpired(b.expiryDate));
  const expired = all.filter((b) => isExpired(b.expiryDate));

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>
        <T>Multiple batches available</T>
        {item && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
            {item.nameEn}
          </Typography>
        )}
      </DialogTitle>
      <DialogContent dividers sx={{ p: 0 }}>
        <List disablePadding>
          {available.map((b, idx) => (
            <ListItemButton key={b.id} onClick={() => onPick(b)} divider>
              <ListItemText
                primary={`Batch ${b.batchNo}`}
                secondary={`${b.expiryDate ? `Expires ${b.expiryDate}` : 'No expiry'} · ${formatQty(b.qtyOnHand)} in stock`}
              />
              <Stack direction="row" spacing={1}>
                {b.id === scannedBatchId && <Chip size="small" color="success" label={tr('Scanned batch')} />}
                {idx === 0 && <Chip size="small" color="primary" label={tr('FEFO suggested')} />}
                {isNearExpiry(b.expiryDate) && <Chip size="small" color="warning" label={tr('Near expiry')} />}
              </Stack>
            </ListItemButton>
          ))}
          {expired.length > 0 && (
            <>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', px: 2, pt: 1.5, pb: 0.5 }}>
                <T>Expired batches cannot be sold.</T>
              </Typography>
              {expired.map((b) => (
                <ListItemButton key={`expired-${b.id}`} disabled divider>
                  <ListItemText
                    primary={`Batch ${b.batchNo}`}
                    secondary={`${b.expiryDate ? `Expires ${b.expiryDate}` : 'No expiry'} · ${formatQty(b.qtyOnHand)} in stock`}
                  />
                  <Chip size="small" color="error" label={tr('Expired')} />
                </ListItemButton>
              ))}
            </>
          )}
        </List>
      </DialogContent>
    </Dialog>
  );
}
