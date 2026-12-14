/** Which invoices carry a card decline nobody has got past yet. Pure; used by Billing. */

export interface DeclineTx {
  invoice_id?: string | null;
  amount: number;
  status: string;
  failed_reason?: string | null;
  created_at: string;
  processed_at?: string | null;
}

export interface OpenDecline { amount: number; at: string; reason: string }

const isPaid = (s: string) => s === 'completed' || s === 'succeeded';
const when = (t: DeclineTx) => new Date(t.processed_at || t.created_at).getTime();

/** A bank or processor refusal: not a payment that went through, not one the caterer voided or replaced. */
export const isDeclinedPayment = (t: Pick<DeclineTx, 'status' | 'failed_reason'>) =>
  !isPaid(t.status) && t.status !== 'voided' && /^(card declined|payment failed)/i.test(t.failed_reason || '');

/** Latest decline per invoice that no later successful payment has cleared. */
export function openDeclines(txs: DeclineTx[]): Map<string, OpenDecline> {
  const lastPaid = new Map<string, number>();
  const latest = new Map<string, DeclineTx>();
  for (const t of txs) {
    if (!t.invoice_id) continue;
    if (isPaid(t.status)) lastPaid.set(t.invoice_id, Math.max(lastPaid.get(t.invoice_id) ?? 0, when(t)));
    else if (isDeclinedPayment(t)) {
      const prev = latest.get(t.invoice_id);
      if (!prev || when(t) > when(prev)) latest.set(t.invoice_id, t);
    }
  }
  const out = new Map<string, OpenDecline>();
  latest.forEach((t, id) => {
    if ((lastPaid.get(id) ?? 0) > when(t)) return;
    out.set(id, { amount: t.amount, at: t.processed_at || t.created_at, reason: describeDecline(t.failed_reason) });
  });
  return out;
}

const CODE_WORDS: Record<string, string> = {
  insufficient_funds: 'Not enough available funds',
  card_velocity_exceeded: 'Card spending limit reached',
  do_not_honor: 'Card issuer gave no reason',
  generic_decline: 'Card issuer gave no reason',
  transaction_not_allowed: 'Card issuer does not allow this kind of payment',
  incorrect_cvc: 'Security code did not match',
  invalid_cvc: 'Security code did not match',
  expired_card: 'Card expired',
  incorrect_number: 'Card number not recognised',
  invalid_number: 'Card number not recognised',
  lost_card: 'Card reported lost',
  stolen_card: 'Card reported stolen',
  pickup_card: 'Card issuer has restricted this card',
  fraudulent: 'Flagged by fraud screening',
  merchant_blacklist: 'Flagged by fraud screening',
};

/** The stored reason in plain words for the caterer, as Stripe reported it. */
export function describeDecline(reason?: string | null): string {
  const text = reason || '';
  const code = text.match(/card declined:\s*([a-z_]+)/i)?.[1]?.toLowerCase();
  const words = code ? CODE_WORDS[code] ?? code.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Payment did not complete';
  return /zip check failed/i.test(text) ? `${words}; billing ZIP did not match` : words;
}
