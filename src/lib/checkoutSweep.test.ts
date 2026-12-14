// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { sweepAction, SWEEP_MIN_AGE_MINUTES } from '../../supabase/functions/_shared/checkoutSweep';

const base = { ageMinutes: 180, sessionStatus: 'expired', intentStatus: null, hasDecline: false, invoicePaidInFull: false };

describe('unfinished checkout clean-up', () => {
  test('an expired page nobody paid on is voided', () => {
    expect(sweepAction(base)).toBe('void_expired');
  });
  test('an expired second attempt on a fully paid invoice is voided as a duplicate', () => {
    expect(sweepAction({ ...base, invoicePaidInFull: true })).toBe('void_duplicate');
  });
  test('an expired page with a bank refusal is recorded as declined, not voided', () => {
    expect(sweepAction({ ...base, hasDecline: true })).toBe('mark_declined');
  });
  test('a bank (ACH) payment still clearing is never closed', () => {
    expect(sweepAction({ ...base, sessionStatus: 'complete', intentStatus: 'processing' })).toBe('leave');
    expect(sweepAction({ ...base, intentStatus: 'processing' })).toBe('leave');
  });
  test('a finished or still-open page is left alone', () => {
    expect(sweepAction({ ...base, sessionStatus: 'complete', intentStatus: 'succeeded' })).toBe('leave');
    expect(sweepAction({ ...base, sessionStatus: 'open' })).toBe('leave');
  });
  test('a page that may still be open is not judged yet', () => {
    expect(sweepAction({ ...base, ageMinutes: SWEEP_MIN_AGE_MINUTES - 1 })).toBe('leave');
  });
});
