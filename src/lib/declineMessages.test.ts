// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { DECLINE_DISCLAIMER, issuerReference, translateDeclineCode } from '../../supabase/functions/_shared/declineMessages';

const CODES = [null, 'card_velocity_exceeded', 'insufficient_funds', 'incorrect_cvc', 'expired_card', 'incorrect_number',
  'do_not_honor', 'generic_decline', 'transaction_not_allowed', 'lost_card', 'stolen_card', 'pickup_card', 'fraudulent',
  'merchant_blacklist', 'something_new'];

describe('declined payment wording', () => {
  test('every line is a suggestion, never an instruction', () => {
    const command = /^(call|ask|use|contact|confirm|verify|check|re-enter|double-check|try|return|authorize|then)\b/i;
    for (const code of CODES) {
      for (const zip of [false, true]) {
        const d = translateDeclineCode(code, null, zip);
        for (const line of d.customerActions) {
          expect(command.test(line)).toBe(false);
          expect(/\b(must|need to|have to|authorize)\b/i.test(line)).toBe(false);
        }
        expect(d.customerExplanation).toContain('Stripe');
        expect(d.customerExplanation).toContain('No charge was made');
        expect(d.customerExplanation).not.toMatch(/[a-z]_[a-z]/);
      }
    }
  });
  test('lost, stolen and fraud outcomes read as an ordinary decline', () => {
    const plain = translateDeclineCode('generic_decline');
    for (const code of ['lost_card', 'stolen_card', 'pickup_card', 'fraudulent', 'merchant_blacklist']) {
      const d = translateDeclineCode(code);
      expect(d.customerHeadline).toBe(plain.customerHeadline);
      expect(d.customerExplanation).toBe(plain.customerExplanation);
      expect(d.customerActions).toEqual(plain.customerActions);
      expect(d.adminReason).toBe(`Card declined: ${code}`);
    }
  });
  test('the card issuer is suggested only when the issuer made the call', () => {
    expect(translateDeclineCode('do_not_honor').suggestIssuer).toBe(true);
    expect(translateDeclineCode('card_velocity_exceeded').suggestIssuer).toBe(true);
    expect(translateDeclineCode('incorrect_cvc').suggestIssuer).toBe(false);
    expect(translateDeclineCode(null).suggestIssuer).toBe(false);
  });
  test('the disclaimer names Stripe and leaves the answer to the card issuer', () => {
    expect(DECLINE_DISCLAIMER).toContain('suggestions');
    expect(DECLINE_DISCLAIMER).toContain('Stripe');
    expect(DECLINE_DISCLAIMER).toContain('only your card issuer can confirm');
  });
  test('reference facts name the business, place, event and amount', () => {
    const facts = Object.fromEntries(issuerReference(144763, 'Ellis Family Reunion').map((f) => [f.label, f.value]));
    expect(facts).toEqual({
      Business: "Soul Train's Eatery LLC",
      'Type of business': 'Catering company',
      Location: 'North Charleston, SC',
      Payment: 'Online card payment, processed by Stripe',
      For: 'Catering for Ellis Family Reunion',
      Amount: '$1,447.63',
    });
    expect(issuerReference(null, null).map((f) => f.label)).toEqual(['Business', 'Type of business', 'Location', 'Payment']);
  });
});
