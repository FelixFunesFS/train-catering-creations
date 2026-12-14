import { parseDateFromLocalString } from '../utils/dateHelpers';

/** Approved invoice states in which an event can still owe money. */
const OWING_INVOICE_STATUSES = ['approved', 'payment_pending', 'partially_paid', 'overdue'];
/** Approved invoice states before any payment has come in. */
const UNPAID_INVOICE_STATUSES = ['approved', 'payment_pending', 'overdue'];
const SUBMISSION_STATUSES = ['pending', 'under_review'];

export interface AttentionSnapshot {
  balanceCents: number;
  paidCents: number;
  nextMilestone: { dueDate: string | null } | null;
}

export interface AttentionInvoice {
  id: string;
  workflow_status: string;
  total_amount?: number | null;
  balance_remaining?: number | null;
}

export interface AttentionQuote {
  id: string;
  workflow_status: string;
  event_date: string;
  created_at?: string | null;
}

function startOfToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** An approved, not-cancelled event whose invoice still has a balance. */
export function owesMoney(
  event: { workflow_status: string; invoice: AttentionInvoice | null },
  snapshots: Map<string, AttentionSnapshot>,
): boolean {
  const { invoice } = event;
  if (!invoice || event.workflow_status === 'cancelled') return false;
  if (!OWING_INVOICE_STATUSES.includes(invoice.workflow_status)) return false;
  const snap = snapshots.get(invoice.id);
  const balance = snap ? snap.balanceCents : (invoice.balance_remaining ?? invoice.total_amount ?? 0);
  return balance > 0;
}

/**
 * Sorts every quote into what needs the admin's attention. One rule set for the
 * status row counts and for what the main events list hides, so they never disagree.
 * - submissions: new requests not yet reviewed, newest first.
 * - awaiting: approved, upcoming, nothing paid, and the first payment date has passed.
 * - overdue: the event date has passed and money is still owed. An agreed future
 *   payment date is a grace period and keeps the event out of this list.
 */
export function classifyAttention<Q extends AttentionQuote, I extends AttentionInvoice>(
  quotes: Q[],
  invoiceByQuote: Map<string, I>,
  snapshots: Map<string, AttentionSnapshot>,
  today: Date = startOfToday(),
) {
  type Event = Q & { invoice: I | null };
  const isPast = (date: string) => parseDateFromLocalString(date).getTime() < today.getTime();
  const byEventDate = (a: Event, b: Event) =>
    parseDateFromLocalString(a.event_date).getTime() - parseDateFromLocalString(b.event_date).getTime();

  const submissions: Q[] = [];
  const overdue: Event[] = [];
  const awaiting: Event[] = [];

  quotes.forEach((quote) => {
    if (SUBMISSION_STATUSES.includes(quote.workflow_status)) {
      submissions.push(quote);
      return;
    }
    const event: Event = { ...quote, invoice: invoiceByQuote.get(quote.id) || null };
    const snap = event.invoice ? snapshots.get(event.invoice.id) : undefined;
    const due = snap?.nextMilestone?.dueDate;
    if (isPast(event.event_date)) {
      if (owesMoney(event, snapshots) && !(due && !isPast(due))) overdue.push(event);
    } else if (
      event.invoice
      && event.workflow_status !== 'cancelled'
      && UNPAID_INVOICE_STATUSES.includes(event.invoice.workflow_status)
      && snap && !(snap.paidCents > 0) && snap.balanceCents > 0
      && !!due && isPast(due)
    ) {
      awaiting.push(event);
    }
  });

  submissions.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  overdue.sort(byEventDate);
  awaiting.sort(byEventDate);
  const overdueCents = overdue.reduce((sum, e) => sum + (snapshots.get(e.invoice!.id)?.balanceCents ?? 0), 0);

  return { submissions, overdue, awaiting, overdueCents };
}

export interface AttentionChangeRequest {
  workflow_status: string;
  invoice_id: string | null;
}

/** A customer's change request needs attention until it is answered; returns the ones waiting and the invoices they belong to. */
export function pendingChangeRequests<R extends AttentionChangeRequest>(requests: R[]) {
  const pending = requests.filter((r) => r.workflow_status === 'pending');
  const invoiceIds = new Set(pending.map((r) => r.invoice_id).filter((id): id is string => !!id));
  return { pending, invoiceIds };
}
