// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { bankPaymentsClearing, onlineAttemptState } from './onlinePaymentState';

const now = new Date('2026-12-14T17:00:00Z').getTime();
const tx = (o: Partial<Parameters<typeof onlineAttemptState>[0]> = {}) => ({
  status: 'pending', payment_method: 'stripe', created_at: '2026-12-14T14:43:00Z', bank_processing_at: null, ...o,
});

describe('online payment attempts', () => {
  test('a card checkout that never finished is not a bank payment', () => {
    expect(onlineAttemptState(tx(), now)).toBe('checkout_unfinished');
    expect(bankPaymentsClearing([tx()])).toHaveLength(0);
  });
  test('a checkout opened within the hour is still open', () => {
    expect(onlineAttemptState(tx({ created_at: '2026-12-14T16:30:00Z' }), now)).toBe('checkout_open');
  });
  test('only a bank payment Stripe confirmed counts as clearing', () => {
    const ach = tx({ bank_processing_at: '2026-12-14T14:50:00Z' });
    expect(onlineAttemptState(ach, now)).toBe('bank_clearing');
    expect(bankPaymentsClearing([tx(), ach])).toEqual([ach]);
  });
  test('finished, failed and offline payments are not attempts', () => {
    expect(onlineAttemptState(tx({ status: 'completed', bank_processing_at: '2026-12-14T14:50:00Z' }), now)).toBeNull();
    expect(onlineAttemptState(tx({ status: 'failed' }), now)).toBeNull();
    expect(onlineAttemptState(tx({ payment_method: 'cash' }), now)).toBeNull();
  });
});
