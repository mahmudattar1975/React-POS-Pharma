// Refill reminders (المرحلة 1 من خارطة الطريق).
//
// For every (customer, item) with a dosage course on a saved sale, this derives when the
// supply runs out (last sale + dosage.durationDays) and lists everyone due within the next
// few days (or overdue). Contacting a patient is recorded locally only; the WhatsApp action
// opens the wa.me deep link with a prefilled bilingual message - sending stays the
// pharmacist's confirmation in WhatsApp itself, nothing is auto-sent.
import { useMemo, useState } from 'react';
import {
  Alert, Box, Button, Chip, Paper, Stack, Table, TableBody, TableCell, TableContainer,
  TableHead, TableRow, TextField, Typography,
} from '@mui/material';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import PageHeader from '../common/PageHeader';
import { useBranchSales } from '../../store/branchSelectors';
import { useCustomerStore } from '../../store/customerStore';
import { useRefillRemindersStore } from '../../store/refillRemindersStore';
import { buildRefillReminders, type RefillReminder } from '../../utils/refillReminders';
import { formatQty } from '../../utils/format';

import { T, useT } from '../../i18n';

function whatsAppLink(reminder: RefillReminder): string | null {
  const digits = reminder.phone.replace(/\D/g, '');
  if (!digits) return null;
  const normalized = digits.startsWith('00') ? digits.slice(2) : digits.startsWith('0') ? `966${digits.slice(1)}` : digits;
  const item = reminder.itemNameEn || reminder.itemNameAr;
  const message =
    `Hello ${reminder.customerName}, this is Al-Shifa Pharmacy. ` +
    `Your ${item} supply is running low (expected to finish around ${reminder.dueDate}). ` +
    'Please contact us to arrange your refill.\n' +
    `مرحباً ${reminder.customerName}، معك صيدلية الشفاء. ` +
    `دواؤك (${reminder.itemNameAr || item}) على وشك النفاد (المتوقع حول ${reminder.dueDate}). ` +
    'يرجى التواصل معنا لتجهيز طلبك.';
  return `https://wa.me/${normalized}?text=${encodeURIComponent(message)}`;
}

export default function RefillRemindersPage() {
  const tr = useT();
  const invoices = useBranchSales();
  const customers = useCustomerStore((s) => s.customers);
  const contacts = useRefillRemindersStore((s) => s.contacts);
  const recordContact = useRefillRemindersStore((s) => s.recordContact);
  const [search, setSearch] = useState('');
  const [notice, setNotice] = useState('');
  const today = new Date().toISOString().slice(0, 10);

  const phonesByCustomerId = useMemo(
    () => Object.fromEntries(customers.filter((c) => c.phone).map((c) => [c.id, c.phone])),
    [customers],
  );
  const allReminders = useMemo(
    () => buildRefillReminders(invoices, { today, phonesByCustomerId }),
    [invoices, today, phonesByCustomerId],
  );
  const reminders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allReminders;
    return allReminders.filter((r) =>
      r.customerName.toLowerCase().includes(q)
      || r.itemNameEn.toLowerCase().includes(q)
      || r.itemNameAr.includes(q)
      || r.phone.includes(q));
  }, [allReminders, search]);

  const overdueCount = allReminders.filter((r) => r.daysUntilDue < 0).length;
  const contactedCount = allReminders.filter((r) => {
    const c = contacts[r.reminderKey];
    return c && c.lastSaleDate === r.lastSaleDate;
  }).length;

  function markContacted(reminder: RefillReminder, channel: 'whatsapp' | 'phone') {
    recordContact(reminder.reminderKey, {
      contactedAt: new Date().toISOString(),
      channel,
      lastSaleDate: reminder.lastSaleDate,
      attempts: 1,
    });
    setNotice(tr('Contact recorded') + ` — ${reminder.customerName} · ${reminder.itemNameEn}`);
  }

  return (
    <Box sx={{ p: 3 }}>
      <PageHeader
        icon={<NotificationsActiveOutlinedIcon fontSize="small" />}
        iconColor="#e65100"
        title={<T>Refill reminders</T>}
        subtitle={<T>Patients whose dispensed course runs out in the next 3 days (or already has), derived from saved sales — dosage is taken from the sale itself</T>}
      />

      <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', mb: 2 }}>
        <Chip size="small" variant="outlined" color="primary" label={`${allReminders.length} due`} />
        <Chip
          size="small"
          variant="outlined"
          color={overdueCount > 0 ? 'error' : 'default'}
          label={`${overdueCount} overdue`}
        />
        <Chip size="small" variant="outlined" color="success" label={`${contactedCount} contacted`} />
      </Stack>

      {notice && (
        <Alert severity="success" onClose={() => setNotice('')} sx={{ mb: 2 }}>
          {notice}
        </Alert>
      )}

      <TextField
        size="small"
        label={tr('Search customer / item / phone')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        sx={{ minWidth: 320, mb: 2 }}
      />

      <TableContainer component={Paper} variant="outlined">
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell><T>Customer</T></TableCell>
              <TableCell><T>Item</T></TableCell>
              <TableCell><T>Last dispensed</T></TableCell>
              <TableCell align="right"><T>Runs out</T></TableCell>
              <TableCell align="right"><T>Remaining qty</T></TableCell>
              <TableCell><T>Status</T></TableCell>
              <TableCell align="right"><T>Actions</T></TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {reminders.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  <Typography color="text.secondary" sx={{ py: 4, textAlign: 'center' }}>
                    <T>No refills due in this view. Patients appear here once their dosage course is about to finish.</T>
                  </Typography>
                </TableCell>
              </TableRow>
            )}
            {reminders.map((r) => {
              const contact = contacts[r.reminderKey];
              const contactedThisCourse = contact && contact.lastSaleDate === r.lastSaleDate;
              const link = whatsAppLink(r);
              return (
                <TableRow key={r.reminderKey} hover>
                  <TableCell>
                    <Typography variant="body2">{r.customerName}</Typography>
                    <Typography variant="caption" color="text.secondary">{r.phone || tr('No phone on file')}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">{r.itemNameEn}</Typography>
                    <Typography variant="caption" color="text.secondary">{r.itemNameAr}</Typography>
                  </TableCell>
                  <TableCell>
                    <Typography variant="body2">{r.lastSaleDate}</Typography>
                    <Typography variant="caption" color="text.secondary">{r.lastInvoiceNo} · {r.durationDays}d</Typography>
                  </TableCell>
                  <TableCell align="right">
                    {r.dueDate}
                    <Typography variant="caption" color={r.daysUntilDue < 0 ? 'error.main' : 'text.secondary'} sx={{ display: 'block' }}>
                      {r.daysUntilDue < 0
                        ? `${Math.abs(r.daysUntilDue)} ${tr('day(s) overdue')}`
                        : r.daysUntilDue === 0
                          ? tr('due today')
                          : `${r.daysUntilDue} ${tr('day(s) left')}`}
                    </Typography>
                  </TableCell>
                  <TableCell align="right">{formatQty(r.qtyRemaining)}</TableCell>
                  <TableCell>
                    {contactedThisCourse ? (
                      <Chip size="small" color="success" variant="outlined" label={`${tr('Contacted')} ×${contact.attempts}`} />
                    ) : (
                      <Chip size="small" color={r.daysUntilDue < 0 ? 'error' : 'warning'} variant="outlined" label={tr('Needs contact')} />
                    )}
                  </TableCell>
                  <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                    {link ? (
                      <Button
                        size="small"
                        startIcon={<WhatsAppIcon fontSize="small" />}
                        component="a"
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => markContacted(r, 'whatsapp')}
                      >
                        <T>WhatsApp</T>
                      </Button>
                    ) : (
                      <Button size="small" onClick={() => markContacted(r, 'phone')}>
                        <T>Mark contacted</T>
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
    </Box>
  );
}
