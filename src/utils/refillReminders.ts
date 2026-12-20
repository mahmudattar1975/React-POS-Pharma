import type { SaleHeader } from '../types/sales';
import { round2 } from './vat';

// Refill reminders (المرحلة 1 من خارطة الطريق): for every (customer, item) dispensed recently,
// the last sale's dosage course (dosage.durationDays frozen on the sale line) says when the
// patient runs out; a reminder becomes due a few days before that. Everything is derived from
// SAVED sales - re-deriving after a reload is stable, and a later master-data edit can never
// rewrite when a past dispense runs out. Only named customers count: a walk-in sale has no one
// to remind, and a returned line's quantity is already netted out of the remaining supply.

export interface RefillReminder {
  // Stable per (customer, item): survives re-derivation so contact state can key on it.
  reminderKey: string;
  customerId: string;
  customerName: string;
  phone: string;
  itemId: string;
  itemNameEn: string;
  itemNameAr: string;
  lastInvoiceNo: string;
  lastSaleDate: string; // ISO date (yyyy-mm-dd)
  durationDays: number;
  dueDate: string; // yyyy-mm-dd the supply runs out (last sale + duration)
  daysUntilDue: number; // negative = overdue
  qtyRemaining: number; // net sold - returned for this course window
}

export const REFILL_DEFAULT_WINDOW_DAYS = 120;
export const REFILL_REMIND_BEFORE_DAYS = 3;

function isoDay(iso: string): string {
  return iso.slice(0, 10);
}

export function addDays(isoDayStr: string, days: number): string {
  const d = new Date(`${isoDayStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromDay: string, toDay: string): number {
  const ms = new Date(`${toDay}T00:00:00Z`).getTime() - new Date(`${fromDay}T00:00:00Z`).getTime();
  return Math.round(ms / 86_400_000);
}

export function buildRefillReminders(
  invoices: SaleHeader[],
  options: {
    today?: string;
    windowDays?: number;
    remindBeforeDays?: number;
    phonesByCustomerId?: Record<string, string>;
  } = {},
): RefillReminder[] {
  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const windowDays = options.windowDays ?? REFILL_DEFAULT_WINDOW_DAYS;
  const remindBefore = options.remindBeforeDays ?? REFILL_REMIND_BEFORE_DAYS;

  interface Accum {
    customerId: string;
    customerName: string;
    itemId: string;
    itemNameEn: string;
    itemNameAr: string;
    lastInvoiceNo: string;
    lastSaleDate: string;
    durationDays: number;
    netQty: number;
  }
  const byKey = new Map<string, Accum>();

  const sorted = [...invoices].sort((a, b) => a.date.localeCompare(b.date));
  for (const invoice of sorted) {
    if (invoice.status !== 'completed' && invoice.status !== 'partially_returned') continue;
    const customerId = invoice.customerId?.trim();
    if (!customerId) continue;
    const saleDay = isoDay(invoice.date);
    for (const line of invoice.lines) {
      const duration = line.dosage?.durationDays;
      if (!duration || duration <= 0) continue;
      const returned = line.returnedQty ?? 0;
      if (line.qty - returned <= 0) continue;
      const key = `${customerId}:${line.itemId}`;
      const prev = byKey.get(key);
      const acc: Accum = prev ?? {
        customerId,
        customerName: invoice.customerNameEn || invoice.customerNameAr || '',
        itemId: line.itemId,
        itemNameEn: line.itemNameEn,
        itemNameAr: line.itemNameAr,
        lastInvoiceNo: invoice.invoiceNo,
        lastSaleDate: saleDay,
        durationDays: duration,
        netQty: 0,
      };
      // A NEW course starts when the previous supply already ran out before this sale
      // (or there is no previous): quantities from the old course no longer count.
      if (prev) {
        const prevDue = addDays(prev.lastSaleDate, prev.durationDays);
        if (saleDay > prevDue) acc.netQty = 0;
      }
      acc.netQty += line.qty - returned;
      acc.lastInvoiceNo = invoice.invoiceNo;
      acc.lastSaleDate = saleDay;
      acc.durationDays = duration;
      acc.customerName = invoice.customerNameEn || invoice.customerNameAr || acc.customerName;
      byKey.set(key, acc);
    }
  }

  const reminders: RefillReminder[] = [];
  for (const acc of byKey.values()) {
    const elapsed = daysBetween(acc.lastSaleDate, today);
    if (elapsed > windowDays) continue; // long-finished courses are not reminders
    const dueDate = addDays(acc.lastSaleDate, acc.durationDays);
    const daysUntilDue = daysBetween(today, dueDate);
    if (daysUntilDue > remindBefore) continue; // not due yet (still has supply)
    reminders.push({
      reminderKey: `${acc.customerId}:${acc.itemId}`,
      customerId: acc.customerId,
      customerName: acc.customerName,
      phone: options.phonesByCustomerId?.[acc.customerId] ?? '',
      itemId: acc.itemId,
      itemNameEn: acc.itemNameEn,
      itemNameAr: acc.itemNameAr,
      lastInvoiceNo: acc.lastInvoiceNo,
      lastSaleDate: acc.lastSaleDate,
      durationDays: acc.durationDays,
      dueDate,
      daysUntilDue,
      qtyRemaining: round2(acc.netQty),
    });
  }
  return reminders.sort((a, b) => a.daysUntilDue - b.daysUntilDue || a.dueDate.localeCompare(b.dueDate));
}
