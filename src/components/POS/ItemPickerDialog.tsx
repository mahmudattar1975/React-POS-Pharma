import { Dialog, DialogTitle, DialogContent, List, ListItemButton, ListItemText, Chip, Typography } from '@mui/material';
import type { Item } from '../../types/catalog';
import { formatMoney } from '../../utils/format';

import { T } from '../../i18n';

interface Props {
  open: boolean;
  items: Item[];
  // One printed cosmetic barcode can belong to several products. The cashier must pick the pack in
  // front of them; the POS never guesses which of the matches was scanned.
  onPick: (item: Item) => void;
  onClose: () => void;
}

export default function ItemPickerDialog({ open, items, onPick, onClose }: Props) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        <T>Multiple items share this barcode</T>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          <T>Choose the item that matches the pack in hand.</T>
        </Typography>
      </DialogTitle>
      <DialogContent dividers sx={{ p: 0 }}>
        <List disablePadding>
          {items.map((item) => (
            <ListItemButton key={item.id} onClick={() => onPick(item)} divider>
              <ListItemText
                primary={item.nameEn}
                secondary={
                  [
                    item.nameAr,
                    item.category,
                    item.unit,
                    formatMoney(item.basePrice),
                  ]
                    .filter((value) => value && value.trim() !== '')
                    .join(' · ')
                }
              />
              <Chip size="small" label={item.barcode} />
            </ListItemButton>
          ))}
        </List>
      </DialogContent>
    </Dialog>
  );
}
