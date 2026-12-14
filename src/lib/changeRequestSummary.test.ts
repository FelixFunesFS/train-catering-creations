// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { describeRequestedChanges } from './changeRequestSummary';

describe('describeRequestedChanges', () => {
  test('a copy of the customer note adds nothing', () => {
    const note = 'Please swap the dirty rice for mac and cheese.\nSame number of people. ';
    expect(describeRequestedChanges({ type: 'modification', details: note }, note)).toEqual([]);
  });

  test('details that differ from the note are kept', () => {
    expect(describeRequestedChanges({ type: 'modification', details: 'Add sweet tea' }, 'See below')).toEqual(['Add sweet tea']);
  });

  test('event details read as plain sentences', () => {
    expect(
      describeRequestedChanges({ type: 'date_change', event_date: '2026-10-24', start_time: '14:30', guest_count: 75, location: 'Charleston Harbor Resort' }),
    ).toEqual(['New date: October 24, 2026', 'Start time: 2:30 PM', 'Guest count: 75', 'Location: Charleston Harbor Resort']);
  });

  test('menu changes list what is added and removed', () => {
    const lines = describeRequestedChanges({
      menu_changes: { sides: { add: ['Collard Greens'], remove: ['Dirty Rice'] }, service_options: { wait_staff_requested: true }, custom_requests: 'No pork' },
    });
    expect(lines).toEqual(['Sides: add Collard Greens', 'Sides: remove Dirty Rice', 'Wait staff requested: Yes', 'Special request: No pork']);
  });

  test('never returns raw brackets or quotes for unknown fields', () => {
    const lines = describeRequestedChanges({ linens: { colour: 'ivory', count: 8 }, notes: ['a', 'b'] });
    expect(lines).toEqual(['Linens: colour ivory, count 8', 'Notes: a, b']);
    expect(lines.join(' ')).not.toMatch(/[{}"\[\]]/);
  });

  test('nothing stored means nothing shown', () => {
    expect(describeRequestedChanges(null)).toEqual([]);
  });
});
