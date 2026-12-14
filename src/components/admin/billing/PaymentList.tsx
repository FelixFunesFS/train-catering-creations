import { useState, useMemo, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { sweepUnfinishedCheckouts } from '@/lib/staleCheckouts';
import { useNavigate } from 'react-router-dom';
import { openDeclines } from '@/lib/paymentDeclines';
import { formatEventType } from '@/utils/textFormatters';
import { formatCurrency } from '@/utils/formatters';
import { getMilestoneLabel, calculateMilestoneBalances } from '@/utils/paymentFormatters';
import { usePagination } from '@/hooks/usePagination';
import { PaginationControls } from '@/components/admin/PaginationControls';
import { format, isAfter, startOfDay, addDays, isEqual } from 'date-fns';
import { useInvoices, usePaymentTransactions, invoiceKeys } from '@/hooks/useInvoices';
import { parseDateFromLocalString } from '@/utils/dateHelpers';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ViewHelpCard } from '../help/ViewHelpCard';
import { StatusPill, statusTone } from '../events/StatusPill';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PaymentRecorder } from './PaymentRecorder';
import { PaymentHistory } from './PaymentHistory';
import { ListSearchInput, matchesSearch } from '../ListSearchInput';
import { DollarSign, Calendar, Users, CreditCard, History, Clock, AlertTriangle, ChevronDown } from 'lucide-react';

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  sent: 'Sent',
  viewed: 'Viewed',
  approved: 'Approved',
  payment_pending: 'Payment pending',
  partially_paid: 'Partially paid',
  paid: 'Paid',
  overdue: 'Overdue',
  cancelled: 'Cancelled',
};

/** One step of the payment plan as the billing summary returns it. */
interface SummaryMilestone {
  id: string;
  milestone_type: string;
  amount_cents: number;
  percentage: number;
  status: string;
  due_date: string | null;
  is_due_now: boolean;
}

function getStatusBadge(status: string) {
  return <StatusPill tone={statusTone(status)} className="shrink-0">{STATUS_LABELS[status] || status}</StatusPill>;
}

type StatusFilter = 'all' | 'awaiting' | 'partial' | 'overdue' | 'paid' | 'declined';

const words = (v?: string | null) => (v ? v.replace(/[_-]+/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '');

export function PaymentList() {
  const { data: invoices, isLoading } = useInvoices();
  const { data: allTransactions } = usePaymentTransactions();
  const queryClient = useQueryClient();

  // Opening Billing tidies payments that were started but never finished
  useEffect(() => {
    let active = true;
    sweepUnfinishedCheckouts().then((changed) => {
      if (!active || changed === 0) return;
      queryClient.invalidateQueries({ queryKey: ['payment-transactions'] });
      queryClient.invalidateQueries({ queryKey: invoiceKeys.all });
    });
    return () => { active = false; };
  }, [queryClient]);

  // Most recent completed payment per invoice
  const lastPaymentByInvoice = useMemo(() => {
    const map = new Map<string, { amount: number; at: string }>();
    (allTransactions || []).forEach((t) => {
      if (!['completed', 'succeeded'].includes(t.status) || !t.invoice_id) return;
      const at = t.processed_at || t.created_at;
      const prev = map.get(t.invoice_id);
      if (!prev || new Date(at) > new Date(prev.at)) map.set(t.invoice_id, { amount: t.amount, at });
    });
    return map;
  }, [allTransactions]);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const [historyInvoiceId, setHistoryInvoiceId] = useState<string | undefined>(undefined);
  // The decline alert email opens Billing with ?filter=declined
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() =>
    new URLSearchParams(window.location.search).get('filter') === 'declined' ? 'declined' : 'all');
  const [openDetailsId, setOpenDetailsId] = useState<string | null>(null);
  const navigate = useNavigate();
  // Invoices whose latest card decline no later payment has cleared
  const declines = useMemo(() => openDeclines(allTransactions || []), [allTransactions]);
  const [search, setSearch] = useState('');

  // Filter to show only sent/approved/payment-related invoices
  const paymentInvoices = invoices?.filter(inv => 
    ['approved', 'payment_pending', 'partially_paid', 'paid', 'overdue'].includes(inv.workflow_status || '')
  ) || [];

  // Apply status filter
  const filteredInvoices = paymentInvoices.filter(inv => {
    const i = inv;
    if (!matchesSearch(search, [i.contact_name, i.email, i.phone, i.event_name, i.invoice_number, i.total_amount])) return false;
    switch (statusFilter) {
      case 'awaiting':
        return ['approved', 'payment_pending'].includes(inv.workflow_status || '');
      case 'partial':
        return inv.workflow_status === 'partially_paid';
      case 'overdue':
        return inv.workflow_status === 'overdue';
      case 'paid':
        return inv.workflow_status === 'paid';
      case 'declined':
        return declines.has(inv.invoice_id || '');
      default:
        return true;
    }
  });

  const declinedCount = paymentInvoices.filter(i => declines.has(i.invoice_id || '')).length;
  const filtersActive = search !== '' || statusFilter !== 'all';
  const clearFilters = () => { setSearch(''); setStatusFilter('all'); };

  // Pagination (10 per page)
  const { currentPage, setCurrentPage, totalPages, startIndex, endIndex } = usePagination(
    filteredInvoices.length,
    10,
    [statusFilter, search]
  );
  const paginatedInvoices = filteredInvoices.slice(startIndex, endIndex);

  // Get next due milestone from invoice milestones
  const getNextMilestone = (milestones: SummaryMilestone[]) => {
    return milestones.find((m) => m.status === 'pending') || null;
  };

  // Check if a milestone is overdue (with 7-day grace period for deposits)
  const isMilestoneOverdue = (dueDate: string | null, milestoneType: string | null) => {
    if (!dueDate) return false;
    const today = startOfDay(new Date());
    const due = startOfDay(parseDateFromLocalString(dueDate));
    
    // 7-day grace period for deposit milestones
    const isDeposit = milestoneType?.toLowerCase().includes('deposit') || 
                      milestoneType?.toLowerCase().includes('booking');
    const graceDays = isDeposit ? 7 : 0;
    const effectiveDue = addDays(due, graceDays);
    
    return isAfter(today, effectiveDue);
  };

  // Check if milestone is due today
  const isMilestoneDueToday = (dueDate: string | null) => {
    if (!dueDate) return false;
    const today = startOfDay(new Date());
    const due = startOfDay(parseDateFromLocalString(dueDate));
    return isEqual(today, due);
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        {[1, 2, 3].map(i => (
          <Skeleton key={i} className="h-32 w-full" />
        ))}
      </div>
    );
  }

  if (paymentInvoices.length === 0) {
    return (
      <Card>
        <CardContent className="py-12 text-center">
          <DollarSign className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
          <h3 className="text-lg font-medium">No Invoices Pending Payment</h3>
          <p className="text-muted-foreground text-sm mt-1">
            Approved estimates will appear here once customers confirm them.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <ViewHelpCard viewKey="billing" />
      <div className="flex items-center justify-between flex-wrap gap-4">
        <h2 className="text-lg font-semibold">Payment Tracking</h2>
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            setHistoryInvoiceId(undefined);
            setShowHistory(true);
          }}
        >
          <History className="h-4 w-4 mr-2" />
          View All Transactions
        </Button>
      </div>

      <div className="sticky top-[calc(env(safe-area-inset-top)+4rem)] md:static z-20 -mx-1 px-1 py-1 bg-background">
        <ListSearchInput value={search} onChange={setSearch} placeholder="Search customer, event, invoice #, phone" />
      </div>

      {/* Status Filter Tabs - Responsive */}
      <Tabs value={statusFilter} onValueChange={(v) => setStatusFilter(v as StatusFilter)}>
        <TabsList className={`flex flex-wrap justify-start gap-1 h-auto p-1 sm:grid ${declinedCount > 0 ? 'sm:grid-cols-6' : 'sm:grid-cols-5'}`}>
          <TabsTrigger value="all" className="text-xs px-2 py-2 min-h-[40px] h-auto sm:px-3">
            All ({paymentInvoices.length})
          </TabsTrigger>
          <TabsTrigger value="awaiting" className="text-xs px-2 py-2 min-h-[40px] h-auto sm:px-3">
            Awaiting ({paymentInvoices.filter(i => ['approved', 'payment_pending'].includes(i.workflow_status || '')).length})
          </TabsTrigger>
          <TabsTrigger value="partial" className="text-xs px-2 py-2 min-h-[40px] h-auto sm:px-3">
            Partial ({paymentInvoices.filter(i => i.workflow_status === 'partially_paid').length})
          </TabsTrigger>
          <TabsTrigger value="overdue" className="text-xs px-2 py-2 min-h-[40px] h-auto sm:px-3">
            Overdue ({paymentInvoices.filter(i => i.workflow_status === 'overdue').length})
          </TabsTrigger>
          <TabsTrigger value="paid" className="text-xs px-2 py-2 min-h-[40px] h-auto sm:px-3">
            Paid ({paymentInvoices.filter(i => i.workflow_status === 'paid').length})
          </TabsTrigger>
          {declinedCount > 0 && (
            <TabsTrigger value="declined" className="text-xs px-2 py-2 min-h-[40px] h-auto sm:px-3">
              Declined ({declinedCount})
            </TabsTrigger>
          )}
        </TabsList>
      </Tabs>
      {filtersActive && (
        <div className="flex justify-end">
          <Button variant="ghost" size="sm" className="min-h-[40px]" onClick={clearFilters}>Clear filters</Button>
        </div>
      )}

      {filteredInvoices.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <DollarSign className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium">No Invoices Found</h3>
            <p className="text-muted-foreground text-sm mt-1">
              {search ? `No invoices match "${search}".` : statusFilter === 'all' 
                ? 'Sent estimates will appear here once customers receive them.'
                : `No invoices match the "${statusFilter}" filter.`}
            </p>
            {filtersActive && (
              <Button variant="outline" size="sm" className="mt-4 min-h-[40px]" onClick={clearFilters}>Clear filters</Button>
            )}
          </CardContent>
        </Card>
      ) : (
        paginatedInvoices.map((invoice) => {
          const totalPaid = invoice.total_paid ?? 0;
          // Use nullish coalescing to properly handle 0 balance (fully paid)
          const balanceRemaining = invoice.balance_remaining ?? (invoice.total_amount ?? 0);
          const progressPercent = invoice.total_amount 
            ? Math.min(100, Math.round((totalPaid / invoice.total_amount) * 100))
            : 0;
          const parsedMilestones = (Array.isArray(invoice.milestones) ? invoice.milestones : []) as unknown as SummaryMilestone[];
          const nextMilestone = getNextMilestone(parsedMilestones);
          const milestoneOverdue = nextMilestone && isMilestoneOverdue(nextMilestone.due_date, nextMilestone.milestone_type);
          const milestoneDueToday = nextMilestone && isMilestoneDueToday(nextMilestone.due_date);

          // Apply waterfall to get remaining balance for next milestone
          const enrichedMilestones = calculateMilestoneBalances(
            parsedMilestones.map((m) => ({
              id: m.id,
              milestone_type: m.milestone_type,
              amount_cents: m.amount_cents,
              percentage: m.percentage,
              status: m.status,
              due_date: m.due_date,
              is_due_now: m.is_due_now,
            })),
            totalPaid
          );
          const enrichedNext = nextMilestone
            ? enrichedMilestones.find((e) => e.id === nextMilestone.id)
            : null;
          const decline = declines.get(invoice.invoice_id || '');
          const detailsOpen = openDetailsId === invoice.invoice_id;
          const detailsId = `billing-details-${invoice.invoice_id}`;

          return (
            <Card key={invoice.invoice_id} className="hover:bg-muted/40 transition-colors">
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="text-base font-medium break-words">
                      {invoice.event_name}
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">
                      {invoice.contact_name} • {invoice.invoice_number}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    {getStatusBadge(invoice.workflow_status || 'draft')}
                    {decline && <StatusPill tone="bad">Card declined</StatusPill>}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {decline && (
                  <div className="flex items-start gap-3 rounded-lg border border-destructive/40 p-3 text-sm">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                    <p className="min-w-0">
                      <span className="font-medium text-destructive">
                        Card declined for <span className="tabular-nums">{formatCurrency(decline.amount)}</span>
                      </span>{' '}
                      <span className="text-muted-foreground">
                        on {format(new Date(decline.at), "MMM d 'at' h:mm a")}. Stripe reported: {decline.reason}. No charge was made.
                      </span>
                    </p>
                  </div>
                )}
                {/* Event & Payment Info */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Event Date</span>
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-muted-foreground" />
                      <span>{invoice.event_date ? format(parseDateFromLocalString(invoice.event_date), 'MMM d, yyyy') : 'TBD'}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Guests</span>
                    <div className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-muted-foreground" />
                      <span>{invoice.guest_count} guests</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Total</span>
                    <div className="flex items-center gap-2">
                      <DollarSign className="h-4 w-4 text-muted-foreground" />
                      <span className="font-medium">{formatCurrency(invoice.total_amount || 0)}</span>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs text-muted-foreground">Balance Due</span>
                    <div className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-muted-foreground" />
                      <span className={balanceRemaining > 0 ? 'font-medium' : 'text-success'}>
                        {balanceRemaining > 0 ? formatCurrency(balanceRemaining) : 'Paid in full'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Next Milestone Due */}
                {nextMilestone && balanceRemaining > 0 && (
                  <div className="flex items-center gap-3 rounded-lg border p-3">
                    {milestoneOverdue ? (
                      <AlertTriangle className="h-4 w-4 text-destructive" />
                    ) : milestoneDueToday ? (
                      <Clock className="h-4 w-4 text-amber-600" />
                    ) : (
                      <Clock className="h-4 w-4 text-muted-foreground" />
                    )}
                    <div className="flex-1 text-sm">
                      <span className="font-medium">
                       {getMilestoneLabel(nextMilestone.milestone_type || '')}:
                      </span>{' '}
                      <span className={milestoneOverdue ? 'text-destructive font-medium' : milestoneDueToday ? 'text-amber-600 font-medium' : ''}>
                        {formatCurrency(enrichedNext?.remainingCents ?? nextMilestone.amount_cents ?? 0)}
                        {enrichedNext && enrichedNext.remainingCents < nextMilestone.amount_cents && (
                          <span className="text-muted-foreground font-normal text-xs ml-1">
                            of {formatCurrency(nextMilestone.amount_cents)} scheduled
                          </span>
                        )}
                      </span>
                      {nextMilestone.due_date && (
                        <span className={milestoneDueToday ? 'text-amber-600' : 'text-muted-foreground'}>
                          {' '}• {milestoneOverdue ? 'Overdue since' : milestoneDueToday ? 'Due today' : 'Due'} {!milestoneDueToday && format(parseDateFromLocalString(nextMilestone.due_date), 'MMM d, yyyy')}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* Payment Progress */}
                <div className="space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">Payment Progress</span>
                    <span className="font-medium">{progressPercent}%</span>
                  </div>
                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-success transition-all duration-300"
                      style={{ width: `${progressPercent}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Paid: {formatCurrency(totalPaid)}</span>
                    <span>Remaining: {formatCurrency(balanceRemaining)}</span>
                  </div>
                  {(() => {
                    const last = lastPaymentByInvoice.get(invoice.invoice_id || '');
                    return (
                      <div className="flex items-center gap-1.5 text-xs text-muted-foreground pt-1">
                        <Clock className="h-3.5 w-3.5" />
                        {last ? (
                          <span>
                            Last payment: <span className="font-medium text-foreground">{formatCurrency(last.amount)}</span> on{' '}
                            {format(new Date(last.at), "MMM d, yyyy 'at' h:mm a")}
                          </span>
                        ) : (
                          <span>No payments yet</span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Actions */}
                <div className="grid grid-cols-2 sm:flex gap-2 pt-2 [&_button]:min-h-[44px] sm:[&_button]:min-h-9">
                  <Button 
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setHistoryInvoiceId(invoice.invoice_id || undefined);
                      setShowHistory(true);
                    }}
                  >
                    <History className="h-4 w-4 mr-2" />
                    History
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-expanded={detailsOpen}
                    aria-controls={detailsId}
                    onClick={() => setOpenDetailsId(detailsOpen ? null : invoice.invoice_id)}
                  >
                    Customer details
                    <ChevronDown className={`h-4 w-4 ml-2 transition-transform motion-reduce:transition-none ${detailsOpen ? 'rotate-180' : ''}`} />
                  </Button>
                  {balanceRemaining > 0 && invoice.workflow_status !== 'cancelled' && (
                    <Button 
                      size="sm"
                      className="bg-success text-success-foreground hover:bg-success/90 max-sm:order-first max-sm:col-span-2"
                      onClick={() => setSelectedInvoiceId(invoice.invoice_id!)}
                    >
                      <CreditCard className="h-4 w-4 mr-2" />
                      Record Payment
                    </Button>
                  )}
                </div>

                {detailsOpen && (
                  <div id={detailsId} className="border-t pt-4 space-y-4 text-sm">
                    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Customer</dt>
                        <dd className="font-medium break-words">{invoice.contact_name || 'Not provided'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Phone</dt>
                        <dd>
                          {invoice.phone ? (
                            <a href={`tel:${invoice.phone}`} className="inline-flex min-h-[44px] items-center font-medium underline underline-offset-4 sm:min-h-0">{invoice.phone}</a>
                          ) : 'Not provided'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Email</dt>
                        <dd>
                          {invoice.email ? (
                            <a href={`mailto:${invoice.email}`} className="inline-flex min-h-[44px] max-w-full items-center font-medium underline underline-offset-4 break-all sm:min-h-0">{invoice.email}</a>
                          ) : 'Not provided'}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Location</dt>
                        <dd className="break-words">{invoice.location || 'Not provided'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Event</dt>
                        <dd>{[invoice.event_type ? formatEventType(invoice.event_type) : '', words(invoice.service_type)].filter(Boolean).join(' · ') || 'Not provided'}</dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-xs text-muted-foreground">Estimate</dt>
                        <dd>
                          {invoice.sent_at ? `Sent ${format(new Date(invoice.sent_at), 'MMM d, yyyy')}` : 'Not sent'}
                          {invoice.viewed_at ? ` · Viewed ${format(new Date(invoice.viewed_at), 'MMM d, yyyy')}` : ''}
                        </dd>
                      </div>
                      {invoice.guest_count_with_restrictions && (
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-xs text-muted-foreground">Dietary needs</dt>
                          <dd className="break-words">{invoice.guest_count_with_restrictions}</dd>
                        </div>
                      )}
                      {invoice.special_requests && (
                        <div className="min-w-0 sm:col-span-2">
                          <dt className="text-xs text-muted-foreground">Customer's requests</dt>
                          <dd className="whitespace-pre-line break-words">{invoice.special_requests}</dd>
                        </div>
                      )}
                    </dl>
                    {invoice.quote_id && (
                      <Button variant="outline" size="sm" className="min-h-[44px] sm:min-h-9" onClick={() => navigate(`/admin/event/${invoice.quote_id}`)}>
                        Open event
                      </Button>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })
      )}

      <PaginationControls
        currentPage={currentPage}
        totalPages={totalPages}
        startIndex={startIndex}
        endIndex={endIndex}
        totalItems={filteredInvoices.length}
        onPageChange={setCurrentPage}
      />

      {/* Payment Recorder Modal */}
      {selectedInvoiceId && (
        <PaymentRecorder
          invoiceId={selectedInvoiceId}
          onClose={() => setSelectedInvoiceId(null)}
        />
      )}

      {/* Payment History Modal */}
      {showHistory && (
        <PaymentHistory 
          invoiceId={historyInvoiceId}
          onClose={() => {
            setShowHistory(false);
            setHistoryInvoiceId(undefined);
          }} 
        />
      )}
    </div>
  );
}
