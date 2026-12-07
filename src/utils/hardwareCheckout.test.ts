import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_HARDWARE_SETTINGS } from '../types/hardware';
import type { TerminalResult } from '../types/hardware';
import type { Payment } from '../types/sales';
import { cardCharges, chargeCardTenders, shouldOpenDrawer } from './hardwareCheckout';

const cash = (amount = 100): Payment => ({ method: 'cash', amount });
const card = (amount = 57.5, network: Payment['cardNetwork'] = 'mada'): Payment => ({ method: 'card', amount, cardNetwork: network });

function approved(reference: string, authCode = '123456'): TerminalResult {
  return { reference, status: 'approved', approved: true, amount: 57.5, authCode, rrn: '000000000001', terminalId: 'MOCK' };
}

describe('cardCharges', () => {
  it('plans one call per card row, keeping the row index in the reference', () => {
    expect(cardCharges([cash(), card(10, 'visa'), { method: 'points', amount: 5 }, card(20, 'amex')], 'SIM-1')).toEqual([
      { index: 1, amount: 10, currency: 'SAR', reference: 'SIM-1-2', cardNetwork: 'visa' },
      { index: 3, amount: 20, currency: 'SAR', reference: 'SIM-1-4', cardNetwork: 'amex' },
    ]);
  });

  it('plans nothing when every tender is non-card', () => {
    expect(cardCharges([cash(), { method: 'wasfaty', amount: 50 }], 'SIM-2')).toEqual([]);
  });
});

describe('shouldOpenDrawer', () => {
  const printer = { ...DEFAULT_HARDWARE_SETTINGS, drawerConnection: 'printer' as const };

  it('never opens for a card-only sale', () => {
    expect(shouldOpenDrawer([card()], printer, 'sale')).toBe(false);
  });

  it('opens for cash on a sale and respects the switches', () => {
    expect(shouldOpenDrawer([cash()], printer, 'sale')).toBe(true);
    expect(shouldOpenDrawer([cash()], { ...printer, openDrawerOnCashSale: false }, 'sale')).toBe(false);
    expect(shouldOpenDrawer([cash()], { ...printer, openDrawerOnCashRefund: false }, 'refund')).toBe(false);
    expect(shouldOpenDrawer([cash()], printer, 'refund')).toBe(true);
  });

  it('does nothing when the drawer is disabled or the reason is a shift', () => {
    expect(shouldOpenDrawer([cash()], { ...printer, drawerConnection: 'disabled' }, 'sale')).toBe(false);
    expect(shouldOpenDrawer([], { ...printer, openDrawerOnShiftOpen: true }, 'shift')).toBe(true);
    expect(shouldOpenDrawer([], { ...printer, openDrawerOnShiftOpen: false }, 'shift')).toBe(false);
  });
});

describe('chargeCardTenders', () => {
  it('returns the payments untouched when there is nothing to charge', async () => {
    const charge = vi.fn();
    const payments = [cash()];
    await expect(chargeCardTenders(payments, 'SIM-3', charge, vi.fn())).resolves.toEqual({ ok: true, payments });
    expect(charge).not.toHaveBeenCalled();
  });

  it('attaches the terminal reference and auth code to an approved tender', async () => {
    const result = await chargeCardTenders([card(57.5, 'mada')], 'SIM-4', async (r) => approved(r.reference), vi.fn());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.payments[0]).toMatchObject({
      terminalReference: 'SIM-4-1',
      terminalAuthCode: '123456',
      terminalRrn: '000000000001',
      terminalId: 'MOCK',
    });
  });

  it('reverses an earlier approval when a later leg is declined', async () => {
    const cancel = vi.fn().mockResolvedValue({});
    const charge = vi
      .fn()
      .mockImplementationOnce(async (r) => approved(r.reference))
      .mockImplementationOnce(async (r) => ({ reference: r.reference, status: 'declined', approved: false, amount: r.amount, message: 'Insufficient funds' } as TerminalResult));

    const result = await chargeCardTenders([card(10), card(20)], 'SIM-5', charge, cancel);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('Insufficient funds') });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith('SIM-5-1');
  });

  it('reverses an earlier approval when the terminal throws', async () => {
    const cancel = vi.fn().mockResolvedValue({});
    const charge = vi
      .fn()
      .mockImplementationOnce(async (r) => approved(r.reference))
      .mockRejectedValueOnce(new Error('Terminal unreachable'));

    const result = await chargeCardTenders([card(10), card(20)], 'SIM-6', charge, cancel);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('Terminal unreachable') });
    expect(cancel).toHaveBeenCalledWith('SIM-6-1');
  });

  it('surfaces a failed reversal: that money needs a human', async () => {
    const cancel = vi.fn().mockRejectedValue(new Error('terminal offline'));
    const charge = vi.fn().mockRejectedValue(new Error('timeout'));
    const result = await chargeCardTenders([card(10), card(20)], 'SIM-7', charge, cancel);
    // First leg threw before any approval, so there is nothing to reverse.
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining('timeout') });

    const charge2 = vi
      .fn()
      .mockImplementationOnce(async (r) => approved(r.reference))
      .mockRejectedValueOnce(new Error('timeout'));
    const result2 = await chargeCardTenders([card(10), card(20)], 'SIM-8', charge2, cancel);
    expect(result2).toMatchObject({ ok: false, message: expect.stringContaining('manual reversal') });
  });
});
