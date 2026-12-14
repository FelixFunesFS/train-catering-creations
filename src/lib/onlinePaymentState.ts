/**
 * What an unfinished online payment row really is. Pure; used by Billing and the estimate editors.
 * A row is created the moment checkout opens, so "pending" alone says nothing about a bank payment:
 * only Stripe's confirmation (bank_processing_at) means a bank (ACH) transfer is clearing.
 */

export interface OnlineTx {
  status: string;
  payment_method?: string | null;
  created_at: string;
  bank_processing_at?: string | null;
}

export type OnlineAttempt = 'bank_clearing' | 'checkout_open' | 'checkout_unfinished';

/** Stripe closes an unused checkout page after one hour (see create-checkout-session). */
export const CHECKOUT_LIFETIME_MS = 60 * 60 * 1000;

export function onlineAttemptState(tx: OnlineTx, now: number = Date.now()): OnlineAttempt | null {
  if (tx.status !== 'pending' || tx.payment_method !== 'stripe') return null;
  if (tx.bank_processing_at) return 'bank_clearing';
  return now - new Date(tx.created_at).getTime() < CHECKOUT_LIFETIME_MS ? 'checkout_open' : 'checkout_unfinished';
}

/** Only these block the customer from starting another online payment. */
export const bankPaymentsClearing = <T extends OnlineTx>(txs: T[]): T[] =>
  txs.filter(t => onlineAttemptState(t) === 'bank_clearing');

export const ONLINE_ATTEMPT_LABEL: Record<OnlineAttempt, string> = {
  bank_clearing: 'Bank transfer clearing',
  checkout_open: 'Checkout open now',
  checkout_unfinished: 'Checkout not finished',
};

export const ONLINE_ATTEMPT_NOTE: Record<OnlineAttempt, string> = {
  bank_clearing: 'Usually clears in 3-5 business days. The customer cannot start another online payment until it clears or fails.',
  checkout_open: 'The customer opened the payment page and can still finish. No money has moved.',
  checkout_unfinished: 'The payment page was opened but no payment went through. The customer can pay again at any time.',
};
