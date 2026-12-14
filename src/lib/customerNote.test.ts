// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { customerFacingNote, stripAutoNote } from '../../supabase/functions/_shared/customerNote';

const filler = 'Catering service for Wilson Family Reunion on 2027-07-31';

describe('note shown to customers', () => {
  test('an automatic filler line alone is not a note', () => {
    expect(customerFacingNote(filler)).toBe('');
    expect(stripAutoNote(filler)).toBe('');
    expect(customerFacingNote(null)).toBe('');
  });

  test("the customer's own request is not shown as a note from the caterer", () => {
    const notes = `Customer requests: Hotdogs with fixin\n\n${filler}`;
    expect(customerFacingNote(notes)).toBe('');
    expect(stripAutoNote(notes)).toBe('Customer requests: Hotdogs with fixin');
  });

  test('what the caterer wrote is kept', () => {
    const notes = `${filler}\nFor 25 Guests we would suggest doing a charcuterie board.`;
    expect(customerFacingNote(notes)).toBe('For 25 Guests we would suggest doing a charcuterie board.');
    expect(customerFacingNote('Yes we offer Mini Chicken and Waffles ')).toBe('Yes we offer Mini Chicken and Waffles');
  });

  test('stored item codes read as plain names', () => {
    const notes = `${filler}\n\nUpdated 11/22/26: Proteins changed from "["bbq-chicken"]" to "["bbq-chicken","honey-glazed-ham"]" per customer request . —F`;
    expect(customerFacingNote(notes)).toBe(
      'Updated 11/22/26: Proteins changed from Bbq Chicken to Bbq Chicken, Honey Glazed Ham per customer request . —F',
    );
  });
});
