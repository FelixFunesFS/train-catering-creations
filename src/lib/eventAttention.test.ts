// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { classifyAttention, owesMoney, pendingChangeRequests, type AttentionInvoice, type AttentionQuote, type AttentionSnapshot } from './eventAttention';

const TODAY = new Date(2026, 5, 15); // Jun 15, 2026

const quote = (id: string, workflow_status: string, event_date: string, created_at = '2026-06-01T12:00:00Z'): AttentionQuote =>
  ({ id, workflow_status, event_date, created_at });
const snap = (balanceCents: number, paidCents: number, dueDate: string | null): AttentionSnapshot =>
  ({ balanceCents, paidCents, nextMilestone: dueDate ? { dueDate } : null });

type Row = [AttentionQuote, string?, AttentionSnapshot?];
function classify(rows: Row[]) {
  const invoices = new Map<string, AttentionInvoice>();
  const snapshots = new Map<string, AttentionSnapshot>();
  rows.forEach(([q, invoiceStatus, s]) => {
    if (!invoiceStatus) return;
    invoices.set(q.id, { id: `inv-${q.id}`, workflow_status: invoiceStatus, total_amount: 100000 });
    if (s) snapshots.set(`inv-${q.id}`, s);
  });
  const result = classifyAttention(rows.map(r => r[0]), invoices, snapshots, TODAY);
  const ids = (list: Array<{ id: string }>) => list.map(e => e.id);
  return { submissions: ids(result.submissions), awaiting: ids(result.awaiting), overdue: ids(result.overdue), overdueCents: result.overdueCents };
}

describe('what needs attention on the admin events screen', () => {
  test('new and under-review requests are submissions, newest first, and never count as owing', () => {
    const r = classify([
      [quote('older', 'pending', '2026-05-01', '2026-06-01T12:00:00Z'), 'sent', snap(100000, 0, '2026-04-01')],
      [quote('newer', 'under_review', '2026-08-01', '2026-06-10T12:00:00Z')],
    ]);
    expect(r).toEqual({ submissions: ['newer', 'older'], awaiting: [], overdue: [], overdueCents: 0 });
  });

  test('approved, upcoming, nothing paid and the first payment date has passed is awaiting deposit', () => {
    const r = classify([[quote('q', 'approved', '2026-07-20'), 'approved', snap(100000, 0, '2026-06-10')]]);
    expect(r.awaiting).toEqual(['q']);
    expect(r.overdue).toEqual([]);
  });

  test('not awaiting while the first payment date is today or later, or once any payment is in', () => {
    const r = classify([
      [quote('due-today', 'approved', '2026-07-20'), 'approved', snap(100000, 0, '2026-06-15')],
      [quote('paid-some', 'confirmed', '2026-07-20'), 'payment_pending', snap(90000, 10000, '2026-06-10')],
      [quote('not-approved', 'estimated', '2026-07-20'), 'sent', snap(100000, 0, '2026-06-10')],
      [quote('cancelled', 'cancelled', '2026-07-20'), 'approved', snap(100000, 0, '2026-06-10')],
    ]);
    expect(r.awaiting).toEqual([]);
  });

  test('a past event that still owes money is past due, soonest event first, with the balance totalled', () => {
    const r = classify([
      [quote('later', 'confirmed', '2026-06-10'), 'partially_paid', snap(20000, 80000, '2026-05-27')],
      [quote('earlier', 'confirmed', '2026-05-20'), 'overdue', snap(30000, 70000, null)],
    ]);
    expect(r.overdue).toEqual(['earlier', 'later']);
    expect(r.overdueCents).toBe(50000);
    expect(r.awaiting).toEqual([]);
  });

  test('an agreed future payment date keeps a past event out of past due', () => {
    const rows: Row[] = [[quote('grace', 'confirmed', '2026-06-01'), 'partially_paid', snap(30000, 70000, '2026-06-20')]];
    expect(classify(rows).overdue).toEqual([]);
    expect(owesMoney({ workflow_status: 'confirmed', invoice: { id: 'inv-grace', workflow_status: 'partially_paid' } },
      new Map([['inv-grace', snap(30000, 70000, '2026-06-20')]]))).toBe(true);
  });

  test('unapproved, cancelled and fully paid past events are never past due', () => {
    const r = classify([
      [quote('unapproved', 'estimated', '2026-06-01'), 'viewed', snap(100000, 0, '2026-05-01')],
      [quote('cancelled', 'cancelled', '2026-06-01'), 'approved', snap(100000, 0, '2026-05-01')],
      [quote('paid', 'completed', '2026-06-01'), 'paid', snap(0, 100000, null)],
      [quote('settled', 'confirmed', '2026-06-01'), 'partially_paid', snap(0, 100000, null)],
    ]);
    expect(r.overdue).toEqual([]);
    expect(r.overdueCents).toBe(0);
  });

  test('without a payment snapshot the remaining balance decides, and a zero balance is not replaced by the total', () => {
    const owes = (invoice: AttentionInvoice) => owesMoney({ workflow_status: 'confirmed', invoice }, new Map());
    expect(owes({ id: 'a', workflow_status: 'approved', total_amount: 5000 })).toBe(true);
    expect(owes({ id: 'b', workflow_status: 'approved', total_amount: 5000, balance_remaining: 0 })).toBe(false);
    expect(owes({ id: 'c', workflow_status: 'approved', total_amount: 0 })).toBe(false);
  });
});

describe('change requests', () => {
  test('a request counts until it is answered, and flags its event', () => {
    const { pending, invoiceIds } = pendingChangeRequests([
      { workflow_status: 'pending', invoice_id: 'inv-1' },
      { workflow_status: 'approved', invoice_id: 'inv-2' },
      { workflow_status: 'rejected', invoice_id: 'inv-3' },
      { workflow_status: 'pending', invoice_id: null },
    ]);
    expect(pending.length).toBe(2);
    expect([...invoiceIds]).toEqual(['inv-1']);
  });
});
