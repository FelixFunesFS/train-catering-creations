import { usePaymentSnapshots, type PaymentSnapshot } from '@/hooks/usePaymentSnapshots';
import { PaymentSnapshotCompact, getOverdueInfo } from './PaymentSnapshotView';
import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { usePagination } from '@/hooks/usePagination';
import { PaginationControls } from '@/components/admin/PaginationControls';
import { format } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { useQuotes } from '@/hooks/useQuotes';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Search, X, Eye, Loader2, FileText, Receipt, Mail, MailOpen, Globe, List, CalendarDays, CalendarRange, Phone, Shield, CreditCard, DollarSign } from 'lucide-react';
import { useToast } from '@/hooks/use-toast';
import { isMilitaryEvent, getMilitaryBadgeStyles } from '@/utils/eventTypeUtils';
import { getPaymentStatus, getNextUnpaidMilestone } from '@/utils/statusHelpers';
import { SendPaymentReminderDialog } from './SendPaymentReminderDialog';
import { PaymentRecorder } from '@/components/admin/billing/PaymentRecorder';
import { EventWeekView } from './EventWeekView';
import { EventMonthView } from './EventMonthView';
import { DateNavigation } from './DateNavigation';
import { EventFilters, StatusFilter, ServiceTypeFilter, SortBy, SortOrder } from './EventFilters';
import { SortableTableHead } from './SortableTableHead';
import { QuickEventDialog } from './QuickEventDialog';
import { MobileFilterSheet } from './MobileFilterSheet';
import { Plus } from 'lucide-react';
import { AdminApproveButton } from './AdminApproveButton';
import { LogContactDialog } from './LogContactDialog';
import { StickyNote, Inbox } from 'lucide-react';
import { AttentionBar, AttentionPanel, type AttentionKey } from './AttentionBar';
import { SubmissionsPanel } from './SubmissionsPanel';
import { getProposalStatus, isPreApproval } from '@/utils/proposalStatus';
import { formatDateTimeShortET } from '@/utils/formatters';
import { parseDateFromLocalString } from '@/utils/dateHelpers';
import { Database } from '@/integrations/supabase/types';

type QuoteRequest = Database['public']['Tables']['quote_requests']['Row'];

// Fetch raw invoices for email tracking fields
function useRawInvoices() {
  return useQuery({
    queryKey: ['invoices', 'raw-for-events'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('invoices')
        .select(`
          id, 
          quote_request_id, 
          workflow_status, 
          total_amount, 
          sent_at, 
          viewed_at, 
          email_opened_at, 
          invoice_number,
          last_customer_interaction,
          payment_milestones (
            id,
            milestone_type,
            status,
            due_date
          )
        `)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      return data;
    },
    staleTime: 1000 * 60 * 2,
  });
}

const eventStatusColors: Record<string, string> = {
  pending: 'text-yellow-700 border-yellow-500/20',
  under_review: 'bg-blue-500/10 text-blue-700 border-blue-500/20',
  estimated: 'bg-purple-500/10 text-purple-700 border-purple-500/20',
  quoted: 'bg-indigo-500/10 text-indigo-700 border-indigo-500/20',
  approved: 'bg-green-500/10 text-green-700 border-green-500/20',
  confirmed: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20',
  awaiting_payment: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20',
  paid: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20',
  partially_paid: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20',
  payment_pending: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20',
  completed: 'bg-gray-500/10 text-gray-700 border-gray-500/20',
  cancelled: 'bg-red-500/10 text-red-700 border-red-500/20',
};

const estimateStatusColors: Record<string, string> = {
  draft: 'bg-gray-500/10 text-gray-700 border-gray-500/20',
  pending_review: 'text-yellow-700 border-yellow-500/20',
  sent: 'bg-blue-500/10 text-blue-700 border-blue-500/20',
  viewed: 'bg-indigo-500/10 text-indigo-700 border-indigo-500/20',
  approved: 'bg-green-500/10 text-green-700 border-green-500/20',
  paid: 'bg-emerald-500/10 text-emerald-700 border-emerald-500/20',
  partially_paid: 'bg-teal-500/10 text-teal-700 border-teal-500/20',
  overdue: 'bg-red-500/10 text-red-700 border-red-500/20',
  cancelled: 'bg-red-500/10 text-red-700 border-red-500/20',
};

// Map granular DB statuses to admin-friendly business labels
const eventStatusLabels: Record<string, string> = {
  awaiting_payment: 'Confirmed',
  paid: 'Confirmed',
  partially_paid: 'Confirmed',
  payment_pending: 'Confirmed',
};

function formatStatus(status: string): string {
  if (eventStatusLabels[status]) return eventStatusLabels[status];
  return status.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

function formatCurrency(cents: number | null): string {
  if (!cents) return '—';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(cents / 100);
}

function getActionDetails(quoteStatus: string): { icon: typeof Eye; label: string } {
  const invoiceStatuses = ['approved', 'confirmed', 'paid', 'awaiting_payment'];
  const estimateStatuses = ['estimated', 'quoted'];
  
  if (invoiceStatuses.includes(quoteStatus)) {
    return { icon: Receipt, label: 'View Invoice' };
  }
  if (estimateStatuses.includes(quoteStatus)) {
    return { icon: Eye, label: 'View Estimate' };
  }
  return { icon: FileText, label: 'View Event' };
}

type InvoiceForEvent = {
  id: string;
  quote_request_id: string | null;
  workflow_status: Database['public']['Enums']['invoice_workflow_status'];
  total_amount: number;
  sent_at: string | null;
  viewed_at: string | null;
  email_opened_at: string | null;
  invoice_number: string | null;
  last_customer_interaction: string | null;
  payment_milestones: Array<{
    id: string;
    milestone_type: string;
    status: string | null;
    due_date: string | null;
  }> | null;
};

interface EventWithInvoice extends QuoteRequest {
  invoice: InvoiceForEvent | null;
}

const OWING_INVOICE_STATUSES = ['approved', 'payment_pending', 'partially_paid', 'overdue'];

/** An approved, not-cancelled event whose invoice still has a balance. */
function owesMoney(e: EventWithInvoice, snapshots: Map<string, PaymentSnapshot>): boolean {
  if (!e.invoice || e.workflow_status === 'cancelled') return false;
  if (!OWING_INVOICE_STATUSES.includes(e.invoice.workflow_status)) return false;
  const snap = snapshots.get(e.invoice.id);
  const balance = snap ? snap.balanceCents : ((e.invoice as any).balance_remaining ?? e.invoice.total_amount ?? 0);
  return balance > 0;
}

type ViewMode = 'list' | 'week' | 'month';

interface EventListProps {
  excludeStatuses?: string[];
}

export function EventList({ excludeStatuses = [] }: EventListProps) {
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [currentDate, setCurrentDate] = useState(new Date());
  const [reminderDialogEvent, setReminderDialogEvent] = useState<EventWithInvoice | null>(null);
  const [paymentInvoiceId, setPaymentInvoiceId] = useState<string | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const { toast } = useToast();
  
  // Filter & Sort state - default to newest submissions first
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [serviceTypeFilter, setServiceTypeFilter] = useState<ServiceTypeFilter>('all');
  const [sortBy, setSortBy] = useState<SortBy>('date');
  const [sortOrder, setSortOrder] = useState<SortOrder>('asc');
  
  // Handle column header clicks for sorting
  const handleSort = useCallback((key: SortBy) => {
    if (sortBy === key) {
      // Toggle order if clicking same column
      setSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setSortBy(key);
      // Default to desc for submitted (newest first), asc for others
      setSortOrder(key === 'submitted' ? 'desc' : 'asc');
    }
  }, [sortBy]);
  
  const navigate = useNavigate();
  
  const { data: quotes, isLoading: quotesLoading, error: quotesError } = useQuotes({ search: search || undefined });
  const { data: invoices, isLoading: invoicesLoading } = useRawInvoices();
  const snapshots = usePaymentSnapshots();
  // Every quote, unsearched: drives the status row so its counts hold still while the list is searched or filtered.
  const { data: allQuotes } = useQuotes();
  const invoiceByQuote = useMemo(() => {
    const map = new Map<string, InvoiceForEvent>();
    (invoices || []).forEach(inv => {
      if (inv.quote_request_id && !map.has(inv.quote_request_id)) map.set(inv.quote_request_id, inv as InvoiceForEvent);
    });
    return map;
  }, [invoices]);

  // Join quotes with their invoices and apply filters/sorting
  const eventsWithInvoices = useMemo((): EventWithInvoice[] => {
    if (!quotes) return [];
    
    let result = quotes.map(quote => ({
      ...quote,
      invoice: invoiceByQuote.get(quote.id) || null,
    }));

    // Exclude specified statuses (new submissions are listed from the status row instead)
    if (excludeStatuses.length > 0) {
      result = result.filter(e => !excludeStatuses.includes(e.workflow_status));
    }

    // Apply status filter
    if (statusFilter !== 'all') {
      const statusMap: Record<StatusFilter, string[]> = {
        all: [],
        pending: ['pending', 'under_review'],
        confirmed: ['confirmed', 'approved', 'quoted', 'estimated', 'awaiting_payment', 'paid', 'partially_paid', 'payment_pending'],
        completed: ['completed'],
        cancelled: ['cancelled'],
      };
      result = result.filter(e => statusMap[statusFilter].includes(e.workflow_status));
    }

    // Apply service type filter
    if (serviceTypeFilter !== 'all') {
      result = result.filter(e => e.service_type === serviceTypeFilter);
    }

    // Apply sorting
    result.sort((a, b) => {
      let comparison = 0;
      switch (sortBy) {
        case 'submitted':
          comparison = new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime();
          break;
        case 'date':
          comparison = parseDateFromLocalString(a.event_date).getTime() - parseDateFromLocalString(b.event_date).getTime();
          break;
        case 'name':
          comparison = a.contact_name.localeCompare(b.contact_name);
          break;
        case 'event':
          comparison = a.event_name.localeCompare(b.event_name);
          break;
        case 'guests':
          comparison = a.guest_count - b.guest_count;
          break;
        case 'status':
          comparison = a.workflow_status.localeCompare(b.workflow_status);
          break;
        case 'invoice':
          const aInv = a.invoice?.invoice_number || '';
          const bInv = b.invoice?.invoice_number || '';
          comparison = aInv.localeCompare(bInv);
          break;
        case 'total':
          comparison = (a.invoice?.total_amount || 0) - (b.invoice?.total_amount || 0);
          break;
        case 'edited':
          comparison = new Date(a.updated_at || 0).getTime() - new Date(b.updated_at || 0).getTime();
          break;
      }
      return sortOrder === 'asc' ? comparison : -comparison;
    });

    return result;
  }, [quotes, invoiceByQuote, excludeStatuses, statusFilter, serviceTypeFilter, sortBy, sortOrder]);

  const isLoading = quotesLoading || invoicesLoading;

  // Past events collapse: hide past events unless they still owe money.
  // Searching or picking a status filter shows everything.
  const [showPast, setShowPast] = useState<boolean>(() => {
    try { return localStorage.getItem('admin.events.showPast') === 'true'; } catch { return false; }
  });
  const toggleShowPast = () => setShowPast(v => {
    try { localStorage.setItem('admin.events.showPast', String(!v)); } catch {}
    return !v;
  });
  // What needs attention, shown as one status row above the list.
  const attention = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const isPast = (d: string) => parseDateFromLocalString(d).getTime() < today.getTime();
    const byEventDate = (a: EventWithInvoice, b: EventWithInvoice) =>
      parseDateFromLocalString(a.event_date).getTime() - parseDateFromLocalString(b.event_date).getTime();
    const submissions: QuoteRequest[] = [];
    const overdue: EventWithInvoice[] = [];
    const awaiting: EventWithInvoice[] = [];
    (allQuotes || []).forEach(q => {
      if (q.workflow_status === 'pending' || q.workflow_status === 'under_review') { submissions.push(q); return; }
      const e: EventWithInvoice = { ...q, invoice: invoiceByQuote.get(q.id) || null };
      const snap = e.invoice ? snapshots.get(e.invoice.id) : undefined;
      const due = snap?.nextMilestone?.dueDate;
      if (isPast(e.event_date)) {
        // Past event that still owes money. An agreed future due date is a grace period: it stays in the list below.
        if (owesMoney(e, snapshots) && !(due && !isPast(due))) overdue.push(e);
      } else if (
        // Approved, upcoming, nothing paid, and the first payment date has passed.
        e.invoice && e.workflow_status !== 'cancelled'
        && ['approved', 'payment_pending', 'overdue'].includes(e.invoice.workflow_status)
        && snap && !(snap.paidCents > 0) && snap.balanceCents > 0 && !!due && isPast(due)
      ) {
        awaiting.push(e);
      }
    });
    submissions.sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
    overdue.sort(byEventDate);
    awaiting.sort(byEventDate);
    const overdueCents = overdue.reduce((t, e) => t + (snapshots.get(e.invoice!.id)?.balanceCents ?? 0), 0);
    return { submissions, overdue, awaiting, overdueCents };
  }, [allQuotes, invoiceByQuote, snapshots]);
  const counts: Record<AttentionKey, number> = {
    submissions: attention.submissions.length,
    awaiting: attention.awaiting.length,
    overdue: attention.overdue.length,
  };

  const [panel, setPanel] = useState<AttentionKey | null>(null);
  const togglePanel = useCallback((key: AttentionKey) => setPanel(p => (p === key ? null : key)), []);
  const openPanel = panel && counts[panel] > 0 ? panel : null;
  // Open the list when a new submission arrives while this screen is open.
  const prevSubmissions = useRef<number | null>(null);
  useEffect(() => {
    if (!allQuotes) return;
    if (prevSubmissions.current !== null && counts.submissions > prevSubmissions.current) setPanel('submissions');
    prevSubmissions.current = counts.submissions;
  }, [allQuotes, counts.submissions]);

  // Main list: hide past events unless they still owe money. Past-due ones are listed from the status row.
  const { listEvents, hiddenPastCount } = useMemo(() => {
    if (showPast || search || statusFilter !== 'all') return { listEvents: eventsWithInvoices, hiddenPastCount: 0 };
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const overdueIds = new Set(attention.overdue.map(e => e.id));
    let hidden = 0;
    const kept = eventsWithInvoices.filter(e => {
      if (parseDateFromLocalString(e.event_date).getTime() >= today.getTime()) return true;
      if (overdueIds.has(e.id)) return false;
      if (owesMoney(e, snapshots)) return true; // grace period: an agreed future due date
      hidden++;
      return false;
    });
    return { listEvents: kept, hiddenPastCount: hidden };
  }, [eventsWithInvoices, attention.overdue, snapshots, showPast, search, statusFilter]);

  const [logEvent, setLogEvent] = useState<EventWithInvoice | null>(null);
  const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / 86400000);

  // Pagination for list view (15 per page)
  const { currentPage, setCurrentPage, totalPages, startIndex, endIndex } = usePagination(
    listEvents.length,
    15,
    [search, statusFilter, serviceTypeFilter, sortBy, sortOrder, showPast]
  );
  const paginatedEvents = useMemo(
    () => listEvents.slice(startIndex, endIndex),
    [listEvents, startIndex, endIndex]
  );

  const paymentReminderStatuses = ['approved', 'payment_pending', 'partially_paid', 'overdue'];
  // Invoices that can still accept a payment (has remaining balance)
  const takePaymentStatuses = ['approved', 'payment_pending', 'partially_paid', 'overdue', 'sent', 'viewed'];
  
  const handleOpenReminderDialog = useCallback((e: React.MouseEvent, event: EventWithInvoice) => {
    e.stopPropagation();
    setReminderDialogEvent(event);
  }, []);

  if (quotesError) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-destructive">
          Error loading events: {quotesError.message}
        </CardContent>
      </Card>
    );
  }

  const handleEventClick = (event: QuoteRequest) => {
    navigate(`/admin/event/${event.id}`);
  };

  return (
    <TooltipProvider>
      <div className="space-y-4">
        <AttentionBar
          active={openPanel}
          onToggle={togglePanel}
          items={[
            { key: 'submissions', label: 'New submissions', count: counts.submissions, icon: Inbox, tone: 'neutral',
              detail: attention.submissions[0] ? `Latest: ${attention.submissions[0].contact_name}` : 'All caught up' },
            { key: 'awaiting', label: 'Awaiting deposit', count: counts.awaiting, icon: CreditCard, tone: 'warning',
              detail: counts.awaiting ? 'First payment date has passed' : 'None waiting' },
            { key: 'overdue', label: 'Past due', count: counts.overdue, icon: DollarSign, tone: 'danger',
              detail: !counts.overdue ? 'Nothing owed' : attention.overdueCents ? `${formatCurrency(attention.overdueCents)} still owed` : 'Balance still owed' },
          ]}
        />
        {openPanel === 'submissions' && (
          <AttentionPanel title="New submissions" description="Quote requests waiting for review. Open one to build the estimate." onClose={() => setPanel(null)}>
            <SubmissionsPanel submissions={attention.submissions} />
          </AttentionPanel>
        )}
        {openPanel === 'awaiting' && (
          <AttentionPanel title="Awaiting deposit" description="Approved, upcoming, nothing paid yet, and the first payment date has passed. Pay, remind, change the date, or cancel." onClose={() => setPanel(null)}>
            <div className="grid gap-3 md:grid-cols-2">
              {attention.awaiting.map(event => {
                const invoice = event.invoice!;
                const snap = snapshots.get(invoice.id)!;
                const today = new Date(); today.setHours(0, 0, 0, 0);
                const lateDays = daysBetween(parseDateFromLocalString(snap.nextMilestone!.dueDate!), today);
                const untilEvent = daysBetween(today, parseDateFromLocalString(event.event_date));
                const lastContact = invoice.last_customer_interaction;
                return (
                  <div key={event.id} className="flex flex-col p-4 border rounded-lg bg-card cursor-pointer" onClick={() => navigate(`/admin/event/${event.id}`)}>
                    <div className="flex flex-wrap justify-between gap-2 mb-2">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{event.contact_name}</p>
                        <p className="text-sm text-muted-foreground truncate">{event.event_name}</p>
                        <p className="text-sm mt-1"><span className="text-muted-foreground">Event Date:</span> <span className="font-medium">{format(parseDateFromLocalString(event.event_date), 'EEE, MMM d, yyyy')}</span></p>
                      </div>
                      <span className="font-semibold">{formatCurrency(snap.balanceCents)}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-3 text-xs">
                      <Badge variant="outline" className="border-destructive/30 text-destructive">Payment late {lateDays} day{lateDays === 1 ? '' : 's'}</Badge>
                      <Badge variant="outline">{untilEvent === 0 ? 'Event today' : `Event in ${untilEvent} day${untilEvent === 1 ? '' : 's'}`}</Badge>
                      <Badge variant="outline">{lastContact ? `Last contact ${format(new Date(lastContact), 'MMM d')}` : 'No contact logged'}</Badge>
                    </div>
                    <div className="mt-auto flex flex-wrap gap-2">
                      <Button size="sm" className="h-10 text-xs gap-1.5 px-3 bg-success text-success-foreground hover:bg-success/90"
                        onClick={(e) => { e.stopPropagation(); setPaymentInvoiceId(invoice.id); }}>
                        <CreditCard className="h-4 w-4" /> Take Payment
                      </Button>
                      <Button variant="outline" size="sm" className="h-10 text-xs gap-1.5 px-3" onClick={(e) => handleOpenReminderDialog(e, event)}>
                        <DollarSign className="h-4 w-4" /> Remind
                      </Button>
                      <Button variant="outline" size="sm" className="h-10 text-xs gap-1.5 px-3" onClick={(e) => { e.stopPropagation(); setLogEvent(event); }}>
                        <StickyNote className="h-4 w-4" /> Log / Arrange Date
                      </Button>
                      <Button variant="ghost" size="sm" className="h-10 text-xs gap-1.5 px-3" onClick={(e) => { e.stopPropagation(); navigate(`/admin/event/${event.id}`); }}>
                        <Eye className="h-4 w-4" /> Manage / Cancel
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </AttentionPanel>
        )}
        {openPanel === 'overdue' && (
          <AttentionPanel title="Past due" description="Past events that still owe money. Record a payment, send a reminder, or log an arrangement." onClose={() => setPanel(null)}>
            <div className="grid gap-3 md:grid-cols-2">
              {attention.overdue.map(event => {
                const invoice = event.invoice!;
                const snap = snapshots.get(invoice.id);
                return (
                  <div key={event.id} className="flex flex-col p-4 border rounded-lg bg-card cursor-pointer" onClick={() => navigate(`/admin/event/${event.id}`)}>
                    <div className="mb-2 min-w-0">
                      <p className="font-medium truncate">{event.contact_name}</p>
                      <p className="text-sm text-muted-foreground truncate">{event.event_name} · Event Date: <span className="text-foreground font-medium">{format(parseDateFromLocalString(event.event_date), 'MMM d, yyyy')}</span></p>
                    </div>
                    {snap && <div className="mb-3 rounded-md bg-muted/40 px-3 py-2"><PaymentSnapshotCompact snapshot={snap} eventDate={event.event_date} overdue={getOverdueInfo(snap, invoice.workflow_status, event.event_date)} /></div>}
                    <div className="mt-auto flex flex-wrap gap-2">
                      <Button size="sm" className="h-10 text-xs gap-1.5 px-3 bg-success text-success-foreground hover:bg-success/90"
                        onClick={(e) => { e.stopPropagation(); setPaymentInvoiceId(invoice.id); }}>
                        <CreditCard className="h-4 w-4" /> Record Payment
                      </Button>
                      <Button variant="outline" size="sm" className="h-10 text-xs gap-1.5 px-3" onClick={(e) => handleOpenReminderDialog(e, event)}>
                        <DollarSign className="h-4 w-4" /> Remind
                      </Button>
                      <Button variant="outline" size="sm" className="h-10 text-xs gap-1.5 px-3" onClick={(e) => { e.stopPropagation(); setLogEvent(event); }}>
                        <StickyNote className="h-4 w-4" /> Log / Arrange Date
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </AttentionPanel>
        )}

        {/* Controls: 2 rows on mobile, 1 row on desktop */}
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 sticky top-[calc(env(safe-area-inset-top)+3.5rem)] z-20 -mx-1 px-1 py-2 bg-background/95 backdrop-blur sm:static sm:mx-0 sm:px-0 sm:py-0 sm:bg-transparent sm:backdrop-blur-none">
          <div className="flex gap-2 flex-1">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <Input
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                placeholder="Search name, email, event..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                className="pl-9 pr-10 h-10 text-base sm:text-sm [&::-webkit-search-cancel-button]:hidden"
                aria-label="Search events"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-0 top-0 h-10 w-10 flex items-center justify-center text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
            <Button onClick={() => setQuickOpen(true)} className="h-10 px-3 gap-1 shrink-0 sm:hidden" aria-label="New event">
              <Plus className="h-4 w-4" /> New
            </Button>
          </div>

          <div className="flex items-center justify-between gap-2">
            <Tabs value={viewMode} onValueChange={(v) => setViewMode(v as ViewMode)}>
              <TabsList className="h-9">
                <TabsTrigger value="list" className="gap-1.5 px-3" aria-label="List view">
                  <List className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">List</span>
                </TabsTrigger>
                <TabsTrigger value="week" className="gap-1.5 px-3" aria-label="Week view">
                  <CalendarDays className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Week</span>
                </TabsTrigger>
                <TabsTrigger value="month" className="gap-1.5 px-3" aria-label="Month view">
                  <CalendarRange className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Month</span>
                </TabsTrigger>
              </TabsList>
            </Tabs>
            {viewMode === 'list' && (
              <div className="sm:hidden">
                <MobileFilterSheet
                  statusFilter={statusFilter}
                  setStatusFilter={setStatusFilter}
                  serviceTypeFilter={serviceTypeFilter}
                  setServiceTypeFilter={setServiceTypeFilter}
                  sortBy={sortBy}
                  setSortBy={setSortBy}
                  sortOrder={sortOrder}
                  setSortOrder={setSortOrder}
                />
              </div>
            )}
            <Button onClick={() => setQuickOpen(true)} className="h-9 gap-1.5 hidden sm:inline-flex">
              <Plus className="h-4 w-4" /> New Event
            </Button>
          </div>
        </div>
        <QuickEventDialog open={quickOpen} onOpenChange={setQuickOpen} />
        {logEvent && (
          <LogContactDialog open={!!logEvent} onOpenChange={(o) => { if (!o) setLogEvent(null); }}
            quoteId={logEvent.id} invoiceId={logEvent.invoice?.id} customerName={logEvent.contact_name} eventName={logEvent.event_name} />
        )}

        {/* Date Navigation (only for week/month views) */}
        {viewMode !== 'list' && (
          <DateNavigation 
            currentDate={currentDate} 
            viewMode={viewMode} 
            onDateChange={setCurrentDate} 
          />
        )}

        {/* Filters (desktop inline; mobile uses the sheet) */}
        {viewMode === 'list' && (
          <div className="hidden sm:block">
            <EventFilters
              statusFilter={statusFilter}
              setStatusFilter={setStatusFilter}
              serviceTypeFilter={serviceTypeFilter}
              setServiceTypeFilter={setServiceTypeFilter}
              sortBy={sortBy}
              setSortBy={setSortBy}
              sortOrder={sortOrder}
              setSortOrder={setSortOrder}
            />
          </div>
        )}

        {/* Content */}
        <Card>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-lg">
                {viewMode === 'list' ? (showPast || search || statusFilter !== 'all' ? 'All Events' : 'Upcoming Events') :
                 viewMode === 'week' ? 'Week View' : 'Month View'}
              </CardTitle>
              {viewMode === 'list' && !search && statusFilter === 'all' && (showPast || hiddenPastCount > 0) && (
                <Button variant="outline" size="sm" className="h-10 sm:h-9" onClick={toggleShowPast} aria-expanded={showPast}>
                  {showPast ? 'Hide past events' : `Show past events (${hiddenPastCount})`}
                </Button>
              )}
            </div>
            {viewMode === 'list' && !showPast && hiddenPastCount > 0 && !search && statusFilter === 'all' && (
              <p className="text-xs text-muted-foreground mt-1">Past events that still owe money are listed under Past due at the top.</p>
            )}
          </CardHeader>
          <CardContent className="p-3 sm:p-6">
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (viewMode === 'list' ? !listEvents.length : !eventsWithInvoices?.length) ? (
              <p className="text-center py-8 text-muted-foreground">No events found</p>
            ) : viewMode === 'week' ? (
              <EventWeekView 
                events={eventsWithInvoices} 
                currentDate={currentDate}
                onEventClick={handleEventClick}
              />
            ) : viewMode === 'month' ? (
              <EventMonthView 
                events={eventsWithInvoices} 
                currentDate={currentDate}
                onEventClick={handleEventClick}
              />
            ) : (
              <>
              {/* Phone and tablet (below 1024px): cards, two-up from 768px */}
              <div className="grid gap-3 md:grid-cols-2 lg:hidden">
                {paginatedEvents.map((event) => {
                  const { icon: ActionIcon, label: actionLabel } = getActionDetails(event.workflow_status);
                  const invoice = event.invoice;
                  
                  return (
                    <div
                      key={event.id}
                      className="flex flex-col p-4 border rounded-lg bg-card active:bg-muted/50 transition-colors cursor-pointer"
                      onClick={() => navigate(`/admin/event/${event.id}`)}
                    >
                      <div className="flex justify-between items-start mb-2">
                        <div className="min-w-0 flex-1">
                          <p className="font-medium truncate">{event.contact_name}</p>
                          <p className="text-sm text-muted-foreground truncate">{event.event_name}</p>
                          {isMilitaryEvent(event.event_type) && (
                            <Badge className={getMilitaryBadgeStyles().className + " text-[10px] px-1.5 py-0 mt-1"}>
                              <Shield className="h-2.5 w-2.5 mr-0.5" />
                              Military
                            </Badge>
                          )}
                        </div>
                        {/* Show event status badge only when no invoice (avoids redundancy) */}
                        {!invoice && (
                          <Badge 
                            variant="outline" 
                            className={`shrink-0 ml-2 text-xs ${eventStatusColors[event.workflow_status] || ''}`}
                          >
                            {formatStatus(event.workflow_status)}
                          </Badge>
                        )}
                      </div>
                      
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mb-3">
                        <span className="inline-flex items-center gap-1 text-foreground"><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" /><span className="text-muted-foreground">Event Date:</span> <span className="font-medium">{format(parseDateFromLocalString(event.event_date), 'EEE, MMM d, yyyy')}</span></span>
                        <span>{event.guest_count} guests</span>
                        {invoice?.invoice_number && (
                          <span className="font-mono text-xs">{invoice.invoice_number}</span>
                        )}
                        {invoice && (
                          <span className="font-medium text-foreground">
                            {formatCurrency(invoice.total_amount)}
                          </span>
                        )}
                      </div>
                      {invoice && isPreApproval(invoice.workflow_status) ? (() => {
                        const ps = getProposalStatus(invoice)!;
                        const warn = ps.state === 'needs_follow_up';
                        return (
                          <div className={`mb-3 rounded-md px-3 py-2 text-xs ${warn ? 'border border-amber-500/40 text-amber-800 dark:text-amber-300' : 'bg-muted/40'}`}>
                            <p className="font-medium text-foreground">Estimate {formatCurrency(invoice.total_amount)} · {ps.label}{ps.daysSinceSent !== null ? ` (${ps.daysSinceSent}d ago)` : ''}</p>
                            <p className={warn ? '' : 'text-muted-foreground'}>{ps.detail}. No payment is owed until approved.</p>
                          </div>
                        );
                      })() : invoice && snapshots.get(invoice.id) && (
                        <div className="mb-3 rounded-md bg-muted/40 px-3 py-2">
                          <PaymentSnapshotCompact snapshot={snapshots.get(invoice.id)} eventDate={event.event_date} overdue={getOverdueInfo(snapshots.get(invoice.id), invoice.workflow_status, event.event_date)} />
                        </div>
                      )}
                      <div className="flex flex-wrap gap-x-3 text-xs text-muted-foreground mb-2">
                        <span>Submitted: {formatDateTimeShortET(event.created_at!)}</span>
                        {event.updated_at && event.updated_at !== event.created_at && (
                          <span>Edited: {formatDateTimeShortET(event.updated_at)}</span>
                        )}
                      </div>
                      
                      {/* Status badges - show primary status only (avoid redundancy) */}
                      <div className="flex flex-wrap gap-1.5 mb-2">
                        {invoice ? (
                          <>
                            <Badge 
                              variant="outline" 
                              className={`text-xs ${['overdue','payment_pending','partially_paid','paid'].includes(invoice.workflow_status) ? (eventStatusColors[event.workflow_status] || '') : (estimateStatusColors[invoice.workflow_status] || '')}`}
                            >
                              {['overdue','payment_pending','partially_paid','paid'].includes(invoice.workflow_status)
                                ? (['confirmed','completed'].includes(event.workflow_status) ? formatStatus(event.workflow_status) : 'Approved')
                                : formatStatus(invoice.workflow_status)}
                            </Badge>
                            {(() => {
                              const nextMilestone = invoice.payment_milestones 
                                ? getNextUnpaidMilestone(invoice.payment_milestones)
                                : null;
                              const paymentStatus = getPaymentStatus(invoice.workflow_status, nextMilestone?.milestone_type, nextMilestone?.due_date, event.event_date);
                              if (!paymentStatus) return null;
                              return (
                                <Badge variant="outline" className={`text-xs ${paymentStatus.color} border`}>
                                  <CreditCard className="h-3 w-3 mr-0.5" />
                                  {/^overdue$/i.test(paymentStatus.label) ? 'Payment Overdue' : paymentStatus.label}
                                </Badge>
                              );
                            })()}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">No estimate</span>
                        )}
                      </div>

                      {/* Labeled action buttons for mobile */}
                      <div className="mt-auto grid grid-cols-2 gap-2 pt-3 border-t [&>button]:w-full [&>button]:justify-center">
                        {event.phone && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-10 text-xs font-medium gap-1.5 px-3 border-border text-foreground hover:bg-muted hover:text-foreground"
                            onClick={(e) => {
                              e.stopPropagation();
                              window.location.href = `tel:${event.phone}`;
                            }}
                          >
                            <Phone className="h-4 w-4" />
                            Call
                          </Button>
                        )}
                        
                        {invoice && isPreApproval(invoice.workflow_status) && invoice.workflow_status !== 'draft' && (
                          <AdminApproveButton invoiceId={invoice.id} quoteId={event.id} customerName={event.contact_name} />
                        )}
                        {invoice && takePaymentStatuses.includes(invoice.workflow_status) && (
                          <Button
                            size="sm"
                            className="h-10 text-xs font-medium gap-1.5 px-3 bg-success text-success-foreground hover:bg-success/90"
                            aria-label="Take payment"
                            onClick={(e) => { e.stopPropagation(); setPaymentInvoiceId(invoice.id); }}
                          >
                            <CreditCard className="h-4 w-4" />
                            Pay
                          </Button>
                        )}

                        {invoice && paymentReminderStatuses.includes(invoice.workflow_status) && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-10 text-xs font-medium gap-1.5 px-3"
                            onClick={(e) => handleOpenReminderDialog(e, event)}
                          >
                            <DollarSign className="h-4 w-4" />
                            Remind
                          </Button>
                        )}
                        {invoice && (
                          <Button variant="outline" size="sm" className="h-10 text-xs font-medium gap-1.5 px-3"
                            onClick={(e) => { e.stopPropagation(); setLogEvent(event); }}>
                            <StickyNote className="h-4 w-4" /> Log / Arrange
                          </Button>
                        )}
                        
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-10 text-xs font-medium gap-1.5 px-3 bg-muted/60 text-foreground hover:bg-muted hover:text-foreground"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/admin/event/${event.id}`);
                          }}
                        >
                          <ActionIcon className="h-4 w-4" />
                          {actionLabel.replace('View ', '')}
                        </Button>
                        
                        {(invoice?.sent_at || invoice?.viewed_at) && <div className="col-span-2 flex gap-3">
                        {invoice?.sent_at && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            {invoice.email_opened_at ? (
                              <><MailOpen className="h-3 w-3 text-green-600" /> Opened</>
                            ) : (
                              <><Mail className="h-3 w-3 text-blue-600" /> Sent</>
                            )}
                          </span>
                        )}
                        
                        {invoice?.viewed_at && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Globe className="h-3 w-3 text-purple-600" /> Viewed
                          </span>
                        )}
                        </div>}
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* Desktop (1024px and up): table. Invoice # joins at 1200px, the two timestamps at 1340px, so it never scrolls sideways */}
              <div className="hidden lg:block">
              <Table className="[&_th]:px-2 [&_td]:px-2">
                <TableHeader>
                  <TableRow>
                    <SortableTableHead 
                      label="Submitted" 
                      sortKey="submitted" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                      className="hidden min-[1340px]:table-cell"
                    />
                    <SortableTableHead 
                      label="Event Date" 
                      sortKey="date" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableTableHead 
                      label="Customer" 
                      sortKey="name" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableTableHead 
                      label="Event" 
                      sortKey="event" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableTableHead 
                      label="Guests" 
                      sortKey="guests" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableTableHead 
                      label="Status"
                      sortKey="status" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableTableHead 
                      label="Payment" 
                      sortKey="payment_status" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableTableHead 
                      label="Invoice #" 
                      sortKey="invoice" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                      className="hidden min-[1200px]:table-cell"
                    />
                    <SortableTableHead 
                      label="Total" 
                      sortKey="total" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                    />
                    <SortableTableHead 
                      label="Last Edited" 
                      sortKey="edited" 
                      currentSortBy={sortBy} 
                      currentSortOrder={sortOrder}
                      onSort={handleSort}
                      className="hidden min-[1340px]:table-cell"
                    />
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                {paginatedEvents.map((event) => {
                  const { icon: ActionIcon, label: actionLabel } = getActionDetails(event.workflow_status);
                  const invoice = event.invoice;
                  
                  return (
                    <TableRow 
                      key={event.id} 
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => navigate(`/admin/event/${event.id}`)}
                    >
                      <TableCell className="hidden min-[1340px]:table-cell text-muted-foreground whitespace-nowrap">
                        {formatDateTimeShortET(event.created_at!)}
                      </TableCell>
                      <TableCell className="font-medium whitespace-nowrap">
                        {format(parseDateFromLocalString(event.event_date), 'MMM d, yyyy')}
                      </TableCell>
                      <TableCell>
                        <div>
                          <p className="font-medium">{event.contact_name}</p>
                          <p className="text-xs text-muted-foreground truncate max-w-[13rem]" title={event.email}>{event.email}</p>
                          {isMilitaryEvent(event.event_type) && (
                            <Badge className={getMilitaryBadgeStyles().className + " text-[10px] px-1 py-0 mt-0.5"}>
                              <Shield className="h-2.5 w-2.5 mr-0.5" />
                              Military
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {event.event_name}
                      </TableCell>
                      <TableCell>
                        {event.guest_count}
                      </TableCell>
                      <TableCell>
                        <Badge 
                          variant="outline" 
                          className={eventStatusColors[event.workflow_status] || ''}
                        >
                          {formatStatus(event.workflow_status)}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {(() => {
                          if (!invoice) return <span className="text-muted-foreground">—</span>;
                          const ps = getProposalStatus(invoice);
                          if (ps) return (
                            <Badge variant="outline" title={ps.detail} className={`text-xs ${ps.state === 'needs_follow_up' ? 'border-amber-500/40 text-amber-800 dark:text-amber-300' : 'text-muted-foreground'}`}>
                              {ps.label}
                            </Badge>
                          );
                          const nextMilestone = invoice.payment_milestones 
                            ? getNextUnpaidMilestone(invoice.payment_milestones)
                            : null;
                          const paymentStatus = getPaymentStatus(invoice.workflow_status, nextMilestone?.milestone_type, nextMilestone?.due_date, event.event_date);
                          if (!paymentStatus) return <span className="text-muted-foreground">—</span>;
                          return (
                            <Badge variant="outline" className={`text-xs ${paymentStatus.color} border`}>
                              {paymentStatus.label}
                            </Badge>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="hidden min-[1200px]:table-cell">
                        {invoice?.invoice_number ? (
                          <span className="font-mono text-sm">{invoice.invoice_number}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {invoice ? (
                          <span className="font-medium">{formatCurrency(invoice.total_amount)}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden min-[1340px]:table-cell text-muted-foreground whitespace-nowrap">
                        {event.updated_at ? formatDateTimeShortET(event.updated_at) : '—'}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {invoice && isPreApproval(invoice.workflow_status) && invoice.workflow_status !== 'draft' && (
                          <AdminApproveButton invoiceId={invoice.id} quoteId={event.id} customerName={event.contact_name} className="h-8 mr-1" />
                        )}
                        <Button variant="outline" size="sm" className="h-8 mr-1 gap-1 text-xs" aria-label="Log contact" title="Log contact"
                          onClick={(e) => { e.stopPropagation(); setLogEvent(event); }}>
                          <StickyNote className="h-3.5 w-3.5" /><span className="hidden min-[1200px]:inline">Log</span>
                        </Button>
                        {invoice && takePaymentStatuses.includes(invoice.workflow_status) && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                aria-label="Take payment"
                                onClick={(e) => { e.stopPropagation(); setPaymentInvoiceId(invoice.id); }}
                              >
                                <CreditCard className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Take Payment</TooltipContent>
                          </Tooltip>
                        )}
                        {invoice && paymentReminderStatuses.includes(invoice.workflow_status) && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-8 w-8"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleOpenReminderDialog(e, event);
                                }}
                              >
                                <DollarSign className="h-4 w-4" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>Send Payment Reminder</TooltipContent>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
                </TableBody>
              </Table>
              </div>
              </>
            )}
          </CardContent>
          {viewMode === 'list' && (
            <div className="px-3 sm:px-6 pb-4">
              <PaginationControls
                currentPage={currentPage}
                totalPages={totalPages}
                startIndex={startIndex}
                endIndex={endIndex}
                totalItems={listEvents.length}
                onPageChange={setCurrentPage}
              />
            </div>
          )}
        </Card>

        {/* Take Payment dialog (mounted only on demand) */}
        {paymentInvoiceId && (
          <PaymentRecorder invoiceId={paymentInvoiceId} onClose={() => setPaymentInvoiceId(null)} />
        )}

        {/* Payment Reminder Dialog */}
        {reminderDialogEvent && (
          <SendPaymentReminderDialog
            open={!!reminderDialogEvent}
            onOpenChange={(open) => { if (!open) setReminderDialogEvent(null); }}
            quoteId={reminderDialogEvent.id}
            eventName={reminderDialogEvent.event_name}
            primaryEmail={reminderDialogEvent.email}
            invoiceNumber={reminderDialogEvent.invoice?.invoice_number || null}
            totalAmount={reminderDialogEvent.invoice?.total_amount || 0}
          />
        )}
      </div>
    </TooltipProvider>
  );
}
