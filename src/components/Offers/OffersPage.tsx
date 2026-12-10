import { useState } from 'react';
import {
  Box, Typography, Button, Paper, Table, TableHead, TableRow, TableCell, TableBody, Chip,
  IconButton,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import LocalOfferOutlinedIcon from '@mui/icons-material/LocalOfferOutlined';
import PageHeader from '../common/PageHeader';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import { useCatalogStore } from '../../store/catalogStore';
import type { Offer } from '../../types/catalog';
import OfferFormDialog from './OfferFormDialog';
import { formatDiscountPercent } from '../../utils/purchasing';
import { formatMoney, formatQty } from '../../utils/format';

import { T } from '../../i18n';
function offerDetails(offer: Offer): string {
  if (offer.type === 'percent') return `${formatDiscountPercent(offer.percent ?? 0)} off`;
  if (offer.type === 'value') return `SAR ${formatMoney(offer.value ?? 0)} off per unit`;
  return `Buy ${formatQty(offer.buyQty)} Get ${formatQty(offer.freeQty)} Free`;
}

function offerStatus(offer: Offer, today: string): { label: string; color: 'success' | 'info' | 'default' } {
  if (today > offer.activeTo) return { label: 'Expired', color: 'default' };
  if (today < offer.activeFrom) return { label: 'Upcoming', color: 'info' };
  return { label: 'Active', color: 'success' };
}

export default function OffersPage() {
  const { items, offers, addOffer, updateOffer, deleteOffer } = useCatalogStore();
  const [dialog, setDialog] = useState<{ open: boolean; offer: Offer | null }>({ open: false, offer: null });

  const today = new Date().toISOString().slice(0, 10);
  const itemName = (itemId: string) => items.find((i) => i.id === itemId)?.nameEn ?? itemId;

  function save(input: Omit<Offer, 'id'>) {
    if (dialog.offer) updateOffer(dialog.offer.id, input);
    else addOffer(input);
    setDialog({ open: false, offer: null });
  }

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<LocalOfferOutlinedIcon fontSize="small" />}
        iconColor="#e65100"
        title={<T>Offers &amp; Promotions</T>}
      >
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setDialog({ open: true, offer: null })}>
          <T>Add Offer</T>
        </Button>
      </PageHeader>

      <Paper variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Item</T></TableCell>
              <TableCell><T>Offer</T></TableCell>
              <TableCell><T>Label</T></TableCell>
              <TableCell><T>Active From</T></TableCell>
              <TableCell><T>Active To</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {offers.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No offers yet — add one to start promoting an item at checkout.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {offers.map((offer) => {
              const status = offerStatus(offer, today);
              return (
                <TableRow key={offer.id} hover>
                  <TableCell>{itemName(offer.itemId)}</TableCell>
                  <TableCell>{offerDetails(offer)}</TableCell>
                  <TableCell>{offer.label}</TableCell>
                  <TableCell>{offer.activeFrom}</TableCell>
                  <TableCell>{offer.activeTo}</TableCell>
                  <TableCell>
                    <Chip size="small" color={status.color} label={status.label} />
                  </TableCell>
                  <TableCell align="right">
                    <IconButton size="small" aria-label={`Edit offer for ${itemName(offer.itemId)}`} onClick={() => setDialog({ open: true, offer })}>
                      <EditOutlinedIcon fontSize="small" />
                    </IconButton>
                    <IconButton size="small" aria-label={`Delete offer for ${itemName(offer.itemId)}`} onClick={() => deleteOffer(offer.id)}>
                      <DeleteOutlineIcon fontSize="small" />
                    </IconButton>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Paper>

      <OfferFormDialog
        open={dialog.open}
        items={items}
        offers={offers}
        offer={dialog.offer}
        onSave={save}
        onEditExisting={(existing) => setDialog({ open: true, offer: existing })}
        onClose={() => setDialog({ open: false, offer: null })}
      />
    </Box>
  );
}
