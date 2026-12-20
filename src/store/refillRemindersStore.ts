// Persisted contact-attempt log for refill reminders, keyed by the derived reminderKey
// (`${customerId}:${itemId}`). The reminders themselves are always re-derived from saved
// sales (utils/refillReminders.ts); this store only remembers WHO was contacted and WHEN,
// so a later sale (new course) replaces the key's state cleanly via its lastSaleDate.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface RefillContactRecord {
  contactedAt: string; // ISO datetime of the last attempt
  channel: 'whatsapp' | 'phone' | 'note';
  lastSaleDate: string; // course anchor the attempt belongs to; a newer sale resets it
  attempts: number;
}

interface RefillRemindersState {
  contacts: Record<string, RefillContactRecord>;
  recordContact: (reminderKey: string, record: RefillContactRecord) => void;
}

export const useRefillRemindersStore = create<RefillRemindersState>()(
  persist(
    (set) => ({
      contacts: {},
      recordContact: (reminderKey, record) =>
        set((s) => {
          const prev = s.contacts[reminderKey];
          const sameCourse = prev && prev.lastSaleDate === record.lastSaleDate;
          return {
            contacts: {
              ...s.contacts,
              [reminderKey]: { ...record, attempts: sameCourse ? prev.attempts + 1 : 1 },
            },
          };
        }),
    }),
    { name: 'pharmacy-refill-reminders', version: 1 },
  ),
);
