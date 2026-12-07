// The hardware steps of a checkout, kept pure so the money-critical order is unit-tested:
//   1. every card tender is charged on the terminal BEFORE the invoice is issued;
//   2. if a later leg is declined, an earlier approval is reversed (never leave a charged card);
//   3. the cash drawer opens only when cash is involved, after the sale is recorded.
import type { HardwareSettings, TerminalResult } from '../types/hardware';
import type { Payment } from '../types/sales';

export interface CardChargeRequest {
  amount: number;
  currency: string;
  reference: string;
  cardNetwork?: string;
}

export interface IndexedCardCharge extends CardChargeRequest {
  index: number;
}

// One terminal call per card tender row. The reference is the local idempotency key: retrying the
// same checkout reuses it, and the terminal journal answers instead of charging twice.
export function cardCharges(payments: Payment[], invoiceNo: string): IndexedCardCharge[] {
  return payments.flatMap((payment, index) =>
    payment.method === 'card'
      ? [{
          index,
          amount: payment.amount,
          currency: 'SAR',
          reference: `${invoiceNo}-${index + 1}`,
          cardNetwork: payment.cardNetwork,
        }]
      : [],
  );
}

// Cash only: a card/insurance/wasfaty/points sale must never pulse the drawer, and a cash refund
// follows its own switch.
export function shouldOpenDrawer(
  payments: Payment[],
  hardware: HardwareSettings,
  trigger: 'sale' | 'refund' | 'shift',
): boolean {
  if (hardware.drawerConnection === 'disabled') return false;
  if (trigger === 'shift') return hardware.openDrawerOnShiftOpen;
  const hasCash = payments.some((payment) => payment.method === 'cash' && payment.amount > 0);
  if (!hasCash) return false;
  return trigger === 'sale' ? hardware.openDrawerOnCashSale : hardware.openDrawerOnCashRefund;
}

export type ChargeOutcome =
  | { ok: true; payments: Payment[] }
  | { ok: false; message: string };

// Charges every card leg in order and returns the payments enriched with the terminal reference.
// On any failure the already-approved legs are cancelled; a failed cancellation is surfaced
// because that money needs a human, not a silent retry.
export async function chargeCardTenders(
  payments: Payment[],
  invoiceNo: string,
  charge: (request: CardChargeRequest) => Promise<TerminalResult>,
  cancel: (reference: string) => Promise<unknown>,
): Promise<ChargeOutcome> {
  const charges = cardCharges(payments, invoiceNo);
  if (charges.length === 0) return { ok: true, payments };

  const next = payments.map((payment) => ({ ...payment }));
  const approved: string[] = [];

  async function reverseApproved(): Promise<string> {
    const errors: string[] = [];
    for (const reference of approved) {
      try {
        await cancel(reference);
      } catch (err) {
        errors.push(`${reference} (${err instanceof Error ? err.message : String(err)})`);
      }
    }
    return errors.length > 0 ? ` Approved transactions need manual reversal: ${errors.join('; ')}.` : '';
  }

  for (const chargeRequest of charges) {
    try {
      const result = await charge({
        amount: chargeRequest.amount,
        currency: chargeRequest.currency,
        reference: chargeRequest.reference,
        cardNetwork: chargeRequest.cardNetwork,
      });
      if (!result.approved) {
        const suffix = await reverseApproved();
        return { ok: false, message: `${result.message ?? result.status}.${suffix}` };
      }
      approved.push(chargeRequest.reference);
      next[chargeRequest.index] = {
        ...next[chargeRequest.index],
        terminalReference: chargeRequest.reference,
        terminalAuthCode: result.authCode ?? undefined,
        terminalRrn: result.rrn ?? undefined,
        terminalId: result.terminalId ?? undefined,
      };
    } catch (err) {
      const suffix = await reverseApproved();
      return { ok: false, message: `${err instanceof Error ? err.message : String(err)}${suffix}` };
    }
  }

  return { ok: true, payments: next };
}
