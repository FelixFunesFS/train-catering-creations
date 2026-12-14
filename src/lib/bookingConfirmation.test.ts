// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { bookingDepositCovered } from '../../supabase/functions/_shared/bookingConfirmation';

const plan = [
  { amount_cents: 50000, due_date: '2027-03-01' },
  { amount_cents: 10000, due_date: '2027-01-05' },
  { amount_cents: 40000, due_date: '2027-02-01' },
];

describe('when a payment confirms a booking', () => {
  test('a 50-cent payment books nothing', () => {
    expect(bookingDepositCovered(50, 100000, plan)).toBe(false);
  });
  test('the 10% booking deposit confirms the booking', () => {
    expect(bookingDepositCovered(10000, 100000, plan)).toBe(true);
  });
  test('just under the deposit does not', () => {
    expect(bookingDepositCovered(9999, 100000, plan)).toBe(false);
  });
  test('short notice needs the whole amount', () => {
    expect(bookingDepositCovered(50000, 100000, [{ amount_cents: 100000, due_date: '2027-01-05' }])).toBe(false);
    expect(bookingDepositCovered(100000, 100000, [{ amount_cents: 100000, due_date: '2027-01-05' }])).toBe(true);
  });
  test('with no plan saved, only payment in full confirms', () => {
    expect(bookingDepositCovered(500, 100000, [])).toBe(false);
    expect(bookingDepositCovered(100000, 100000, [])).toBe(true);
  });
});
