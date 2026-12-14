// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { describeDecline, openDeclines, type DeclineTx } from './paymentDeclines';

const tx = (status: string, at: string, failed_reason: string | null = null, invoice_id = 'inv1'): DeclineTx =>
  ({ invoice_id, amount: 144763, status, failed_reason, created_at: at, processed_at: at });

describe('openDeclines', () => {
  test('a declined card flags the invoice', () => {
    const open = openDeclines([tx('failed', '2026-12-14T15:00:00Z', 'Card declined: do_not_honor - Your card was declined.')]);
    expect(open.get('inv1')).toEqual({ amount: 144763, at: '2026-12-14T15:00:00Z', reason: 'Card issuer gave no reason' });
  });
  test('a decline seen while the checkout page is still open is flagged too', () => {
    expect(openDeclines([tx('pending', '2026-12-14T15:00:00Z', 'Card declined: insufficient_funds')]).has('inv1')).toBe(true);
  });
  test('a later successful payment clears the flag', () => {
    const open = openDeclines([
      tx('failed', '2026-12-14T15:00:00Z', 'Card declined: do_not_honor'),
      tx('completed', '2026-12-14T15:20:00Z'),
    ]);
    expect(open.size).toBe(0);
  });
  test('a decline after an earlier payment still flags', () => {
    const open = openDeclines([
      tx('completed', '2026-11-01T15:00:00Z'),
      tx('failed', '2026-12-14T15:00:00Z', 'Card declined: card_velocity_exceeded'),
    ]);
    expect(open.get('inv1')?.reason).toBe('Card spending limit reached');
  });
  test('abandoned, replaced and voided checkouts are not declines', () => {
    const open = openDeclines([
      tx('failed', '2026-12-14T15:00:00Z', 'Checkout session expired - no payment attempted'),
      tx('voided', '2026-12-14T15:01:00Z', 'Superseded by new checkout session'),
      tx('voided', '2026-12-14T15:02:00Z', 'Card declined: do_not_honor'),
      tx('completed', '2026-12-14T15:03:00Z', 'Card declined: do_not_honor', 'inv2'),
    ]);
    expect(open.size).toBe(0);
  });
});

describe('describeDecline', () => {
  test('mentions a ZIP mismatch and never shows raw codes with underscores', () => {
    expect(describeDecline('Card declined: do_not_honor - declined (ZIP check failed)')).toBe('Card issuer gave no reason; billing ZIP did not match');
    expect(describeDecline('Card declined: some_new_code')).toBe('Some new code');
    expect(describeDecline('Payment failed: bank account closed')).toBe('Payment did not complete');
  });
});
