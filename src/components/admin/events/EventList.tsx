import { usePaymentSnapshots } from '@/hooks/usePaymentSnapshots';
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
import { StickyNote, Inbox, FilePenLine } from 'lucide-react';
import { AttentionBar, AttentionPanel, type AttentionKey } from './AttentionBar';
import { SubmissionsPanel } from './SubmissionsPanel';
import { ChangeRequestsPanel } from './ChangeRequestsPanel';
import { useChangeRequests } from '@/hooks/useChangeRequests';
import { useEventBuzz } from '@/hooks/useEventBuzz';
import { describeBuzz } from '../../../../supabase/functions/_shared/visitorAlerts';
import { EventRowMenu, type RowAction } from './EventRowMenu';
import { StatusPill, statusTone, toneFromClasses, type Tone } from './StatusPill';
import { classifyAttention, owesMoney, pendingChangeRequests } from '@/lib/eventAttention';
import { getProposalStatus, isPreApproval } from '@/utils/proposalStatus';
import { formatCurrency as formatMoney, formatDateTimeShortET } from '@/utils/formatters';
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

const formatCurrency = (cents: number | null) => (cents ? formatMoney(cents) : '—');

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
  const setPast = useCallback((v: boolean) => {
    try { localStorage.setItem('admin.events.showPast', String(v)); } catch {}
    setShowPast(v);
  }, []);
  // A search or a status filter always looks through past events too.
  const pastForced = !!search || statusFilter !== 'all';
  // What needs attention, shown as one status row above the list.
  const attention = useMemo(
    () => classifyAttention(allQuotes || [], invoiceByQuote, snapshots),
    [allQuotes, invoiceByQuote, snapshots],
  );
  // Customer change requests: counted until answered, and flagged on the event they belong to.
  const { data: changeRequests } = useChangeRequests();
  // Website visits in the two days after a booked event: a quiet line on past events only.
  const { data: buzzByEvent } = useEventBuzz();
  const buzzLine = (eventId: string) => describeBuzz(buzzByEvent?.get(eventId));
  const BUZZ_HINT = 'People who visited the website in the 2 days after this event started, from the Carolinas and Georgia. Phones often show as Charlotte or Atlanta. Events on the same day share these visits.';
  const changes = useMemo(() => pendingChangeRequests(changeRequests || []), [changeRequests]);
  const eventForInvoice = useCallback((invoiceId: string | null) => {
    if (!invoiceId) return undefined;
    const quote = (allQuotes || []).find(q => invoiceByQuote.get(q.id)?.id === invoiceId);
    return quote ? { id: quote.id, label: `${quote.contact_name} · ${quote.event_name}` } : undefined;
  }, [allQuotes, invoiceByQuote]);
  const counts: Record<AttentionKey, number> = {
    submissions: attention.submissions.length,
    changes: changes.pending.length,
    awaiting: attention.awaiting.length,
    overdue: attention.overdue.length,
  };

  // The change-request email links here with ?panel=changes so the list is already open.
  const [panel, setPanel] = useState<AttentionKey | null>(() =>
    new URLSearchParams(window.location.search).get('panel') === 'changes' ? 'changes' : null);
  const togglePanel = useCallback((key: AttentionKey) => setPanel(p => (p === key ? null : key)), []);
  const hasChangeHistory = !!changeRequests?.length;
  const openPanel = panel && (counts[panel] > 0 || (panel === 'changes' && hasChangeHistory)) ? panel : null;
  // Open the list when a new submission arrives while this screen is open.
  const prevSubmissions = useRef<number | null>(null);
  useEffect(() => {
    if (!allQuotes) return;
    if (prevSubmissions.current !== null && counts.submissions > prevSubmissions.current) setPanel('submissions');
    prevSubmissions.current = counts.submissions;
  }, [allQuotes, counts.submissions]);

  // Main list: hide past events unless they still owe money. Past-due ones are listed from the status row.
  const { listEvents, hiddenPastCount } = useMemo(() => {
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
    return showPast || pastForced ? { listEvents: eventsWithInvoices, hiddenPastCount: hidden } : { listEvents: kept, hiddenPastCount: hidden };
  }, [eventsWithInvoices, attention.overdue, snapshots, showPast, pastForced]);
  const pastFilter = { included: showPast || pastForced, forced: pastForced, count: hiddenPastCount, onChange: setPast };

  const [logEvent, setLogEvent] = useState<EventWithInvoice | null>(null);
  const filtersActive = !!search || showPast || statusFilter !== 'all' || serviceTypeFilter !== 'all' || sortBy !== 'date' || sortOrder !== 'asc';
  const clearFilters = () => { setSearch(''); setPast(false); setStatusFilter('all'); setServiceTypeFilter('all'); setSortBy('date'); setSortOrder('asc'); };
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

  /** Every action for one event, built once, so the desktop menu and the phone sheet can never disagree. */
  const rowActions = (event: EventWithInvoice): RowAction[] => {
    const invoice = event.invoice;
    const open = getActionDetails(event.workflow_status);
    return [
      { key: 'open', label: open.label, icon: open.icon, onSelect: () => navigate(`/admin/event/${event.id}`) },
      invoice && takePaymentStatuses.includes(invoice.workflow_status) && { key: 'pay', label: 'Take payment', icon: CreditCard, onSelect: () => setPaymentInvoiceId(invoice.id) },
      invoice && paymentReminderStatuses.includes(invoice.workflow_status) && { key: 'remind', label: 'Send payment reminder', icon: DollarSign, onSelect: () => setReminderDialogEvent(event) },
      { key: 'log', label: 'Log contact or arrange date', icon: StickyNote, onSelect: () => setLogEvent(event) },
      event.phone && { key: 'call', label: `Call ${event.phone}`, icon: Phone, onSelect: () => { window.location.href = `tel:${event.phone}`; } },
      event.email && { key: 'email', label: 'Email customer', icon: Mail, onSelect: () => { window.location.href = `mailto:${event.email}`; } },
    ].filter(Boolean) as RowAction[];
  };

  /** The one action shown outside the menu: approve while awaiting approval, then take payment, otherwise log contact. */
  const renderPrimary = (event: EventWithInvoice, layout: 'row' | 'card') => {
    const invoice = event.invoice;
    const row = layout === 'row';
    const iconSize = 'h-9 w-9 [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11';
    if (invoice && isPreApproval(invoice.workflow_status) && invoice.workflow_status !== 'draft') {
      return <AdminApproveButton invoiceId={invoice.id} quoteId={event.id} customerName={event.contact_name} className={row ? '!h-9' : '!h-11 w-full justify-center'} />;
    }
    const pay = !!invoice && takePaymentStatuses.includes(invoice.workflow_status);
    const Icon = pay ? CreditCard : StickyNote;
    const label = pay ? 'Take payment' : 'Log contact';
    const run = (e: React.MouseEvent) => { e.stopPropagation(); if (pay) setPaymentInvoiceId(invoice!.id); else setLogEvent(event); };
    if (!row) {
      return (
        <Button size="sm" variant={pay ? 'default' : 'outline'} onClick={run}
          className={`h-11 w-full justify-center gap-1.5 px-3 text-xs font-medium ${pay ? 'bg-success bg-none text-success-foreground hover:bg-success/90' : 'border border-border text-foreground hover:bg-muted hover:text-foreground'}`}>
          <Icon className="h-4 w-4" /> {label}
        </Button>
      );
    }
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`${label} for ${event.contact_name}`} onClick={run} className={`${iconSize} ${pay ? 'text-success' : 'text-muted-foreground'}`}>
            <Icon className="h-4 w-4" />
          </Button>
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    );
  };

  /** Booking status shown on a card once an estimate exists. */
  const invoiceStatus = (event: EventWithInvoice): { label: string; tone: Tone } => {
    const status = event.invoice!.workflow_status;
    if (!['overdue', 'payment_pending', 'partially_paid', 'paid'].includes(status)) return { label: formatStatus(status), tone: statusTone(status) };
    return ['confirmed', 'completed'].includes(event.workflow_status)
      ? { label: formatStatus(event.workflow_status), tone: statusTone(event.workflow_status) }
      : { label: 'Approved', tone: 'good' };
  };

  /** Payment label for one event; before approval (table only) it shows where the estimate stands instead. */
  const paymentPill = (event: EventWithInvoice, withProposal: boolean): { label: string; tone: Tone; title?: string } | null => {
    const invoice = event.invoice;
    if (!invoice) return null;
    const ps = withProposal ? getProposalStatus(invoice) : null;
    if (ps) return { label: ps.label, tone: ps.state === 'needs_follow_up' ? 'warn' : 'neutral', title: ps.detail };
    const next = invoice.payment_milestones ? getNextUnpaidMilestone(invoice.payment_milestones) : null;
    const status = getPaymentStatus(invoice.workflow_status, next?.milestone_type, next?.due_date, event.event_date);
    return status ? { label: status.label, tone: toneFromClasses(status.color) } : null;
  };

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
            { key: 'changes', label: 'Change requests', count: counts.changes, icon: FilePenLine, tone: 'warning', openable: hasChangeHistory,
              detail: counts.changes ? 'Waiting for your answer' : hasChangeHistory ? 'All answered' : 'None waiting' },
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
        {openPanel === 'changes' && (
          <AttentionPanel title="Change requests" description="Changes customers asked for from their estimate link. Review each one, then approve or decline with a reply." onClose={() => setPanel(null)}>
            <ChangeRequestsPanel eventFor={eventForInvoice} onOpenEvent={(id) => navigate(`/admin/event/${id}`)} />
          </AttentionPanel>
        )}
        {openPanel === 'awaiting' && (
          <AttentionPanel title="Awaiting deposit" description="Approved, upcoming, nothing paid yet, and the first payment date has passed. Take the payment, or open More to remind, set a new date or open the event." onClose={() => setPanel(null)}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {attention.awaiting.map(event => {
                const invoice = event.invoice!;
                const snap = snapshots.get(invoice.id)!;
                const today = new Date(); today.setHours(0, 0, 0, 0);
                const lateDays = daysBetween(parseDateFromLocalString(snap.nextMilestone!.dueDate!), today);
                const untilEvent = daysBetween(today, parseDateFromLocalString(event.event_date));
                const lastContact = invoice.last_customer_interaction;
                return (
                  <div key={event.id} className="flex min-w-0 flex-col p-4 border rounded-lg bg-card cursor-pointer" onClick={() => navigate(`/admin/event/${event.id}`)}>
                    <div className="flex justify-between gap-3 mb-2">
                      <div className="min-w-0">
                        <p className="font-medium truncate">{event.contact_name}</p>
                        <p className="text-sm text-muted-foreground truncate">{event.event_name}</p>
                        <p className="text-sm mt-1"><span className="text-muted-foreground">Event Date:</span> <span className="font-medium">{format(parseDateFromLocalString(event.event_date), 'EEE, MMM d, yyyy')}</span></p>
                      </div>
                      <span className="shrink-0 font-semibold tabular-nums">{formatCurrency(snap.balanceCents)}</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 mb-3">
                      <StatusPill tone="bad">Payment late {lateDays} day{lateDays === 1 ? '' : 's'}</StatusPill>
                      <StatusPill>{untilEvent === 0 ? 'Event today' : `Event in ${untilEvent} day${untilEvent === 1 ? '' : 's'}`}</StatusPill>
                      <StatusPill>{lastContact ? `Last contact ${format(new Date(lastContact), 'MMM d')}` : 'No contact logged'}</StatusPill>
                    </div>
                    <div className="mt-auto grid grid-cols-2 gap-2 pt-3 border-t">
                      {renderPrimary(event, 'card')}
                      <EventRowMenu layout="card" title={event.contact_name} actions={rowActions(event)} />
                    </div>
                  </div>
                );
              })}
            </div>
          </AttentionPanel>
        )}
        {openPanel === 'overdue' && (
          <AttentionPanel title="Past due" description="Past events that still owe money. Take the payment, or open More to remind or log an arrangement." onClose={() => setPanel(null)}>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {attention.overdue.map(event => {
                const invoice = event.invoice!;
                const snap = snapshots.get(invoice.id);
                return (
                  <div key={event.id} className="flex min-w-0 flex-col p-4 border rounded-lg bg-card cursor-pointer" onClick={() => navigate(`/admin/event/${event.id}`)}>
                    <div className="mb-2 min-w-0">
                      <p className="font-medium truncate">{event.contact_name}</p>
                      <p className="text-sm text-muted-foreground truncate">{event.event_name}</p>
                      <p className="text-sm mt-1"><span className="text-muted-foreground">Event Date:</span> <span className="font-medium">{format(parseDateFromLocalString(event.event_date), 'EEE, MMM d, yyyy')}</span></p>
                    </div>
                    {snap && <div className="mb-3 rounded-md bg-muted/40 px-3 py-2"><PaymentSnapshotCompact snapshot={snap} eventDate={event.event_date} overdue={getOverdueInfo(snap, invoice.workflow_status, event.event_date)} /></div>}
                    <div className="mt-auto grid grid-cols-2 gap-2 pt-3 border-t">
                      {renderPrimary(event, 'card')}
                      <EventRowMenu layout="card" title={event.contact_name} actions={rowActions(event)} />
                    </div>
                  </div>
                );
              })}
            </div>
          </AttentionPanel>
        )}

        {/* Controls: 2 rows on mobile, 1 row on desktop */}
        <div className="flex flex-col sm:flex-row gap-2 sm:gap-3 sticky top-[calc(env(safe-area-inset-top)+4rem)] z-20 -mx-1 px-1 py-2 bg-background sm:static sm:mx-0 sm:px-0 sm:py-0 sm:bg-transparent">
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
                <TabsTrigger value="list" className="gap-1.5 px-3">
                  <List className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
                  List
                </TabsTrigger>
                <TabsTrigger value="week" className="gap-1.5 px-3">
                  <CalendarDays className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
                  Week
                </TabsTrigger>
                <TabsTrigger value="month" className="gap-1.5 px-3">
                  <CalendarRange className="hidden h-3.5 w-3.5 sm:block" aria-hidden="true" />
                  Month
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
                  past={pastFilter}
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
              past={pastFilter}
              onClear={filtersActive ? clearFilters : undefined}
            />
          </div>
        )}

        {/* Content */}
        <Card className={viewMode === 'list' ? 'max-lg:border-0 max-lg:bg-transparent' : undefined}>
          <CardHeader className={`pb-3 ${viewMode === 'list' ? 'max-lg:px-0 max-lg:pt-0' : ''}`}>
            <div className="flex min-h-10 items-center justify-between gap-2 sm:min-h-0">
              <CardTitle className="text-lg">
                {viewMode === 'list' ? (showPast || pastForced ? 'All Events' : 'Upcoming Events') :
                 viewMode === 'week' ? 'Week View' : 'Month View'}
                {viewMode === 'list' && !isLoading && (
                  <span className="ml-2 text-sm font-normal tabular-nums text-muted-foreground">{listEvents.length}</span>
                )}
              </CardTitle>
              {/* Phones keep the filters in a sheet, so the way back to the full list sits here */}
              {viewMode === 'list' && filtersActive && (
                <Button variant="ghost" size="sm" onClick={clearFilters} className="h-10 shrink-0 gap-1 px-2 text-muted-foreground hover:text-foreground sm:hidden">
                  <X className="h-4 w-4" aria-hidden="true" /> Clear filters
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className={`p-3 sm:p-6 ${viewMode === 'list' ? 'max-lg:p-0' : ''}`}>
            {isLoading ? (
              <div className="flex items-center justify-center py-8">
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : (viewMode === 'list' ? !listEvents.length : !eventsWithInvoices?.length) ? (
              <div className="flex flex-col items-center gap-3 py-8 text-center text-muted-foreground">
                <p>{viewMode === 'list' && filtersActive ? 'No events match your search or filters.' : 'No events found'}</p>
                {viewMode === 'list' && filtersActive && (
                  <Button variant="outline" size="sm" className="h-10 gap-1.5" onClick={clearFilters}><X className="h-4 w-4" /> Clear filters</Button>
                )}
              </div>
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
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:hidden">
                {paginatedEvents.map((event) => {
                  const invoice = event.invoice;
                  
                  return (
                    <div
                      key={event.id}
                      className="flex min-w-0 flex-col p-4 border rounded-lg bg-card active:bg-muted/50 transition-colors cursor-pointer"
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
                          <StatusPill tone={statusTone(event.workflow_status)} className="shrink-0 ml-2">{formatStatus(event.workflow_status)}</StatusPill>
                        )}
                      </div>
                      
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground mb-3">
                        <span className="inline-flex items-center gap-1.5 font-medium text-foreground"><CalendarDays className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" /><span className="sr-only">Event date: </span>{format(parseDateFromLocalString(event.event_date), 'EEE, MMM d, yyyy')}</span>
                        <span>{event.guest_count} guests</span>
                        {/* The total is already in the estimate or payment summary below; show it here only when neither is */}
                        {invoice && !isPreApproval(invoice.workflow_status) && !snapshots.get(invoice.id) && (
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
                        {invoice?.invoice_number && <span className="font-mono">{invoice.invoice_number}</span>}
                        <span>Submitted: {formatDateTimeShortET(event.created_at!)}</span>
                        {event.updated_at && event.updated_at !== event.created_at && (
                          <span>Edited: {formatDateTimeShortET(event.updated_at)}</span>
                        )}
                      </div>
                      {buzzLine(event.id) && (
                        <p className="mb-2 flex items-start gap-1.5 text-xs text-muted-foreground" title={BUZZ_HINT}>
                          <Globe className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                          <span><span className="sr-only">After the event: </span>{buzzLine(event.id)}</span>
                        </p>
                      )}
                      
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 mb-3">
                        {invoice ? (
                          <>
                            <StatusPill tone={invoiceStatus(event).tone}>{invoiceStatus(event).label}</StatusPill>
                            {changes.invoiceIds.has(invoice.id) && <StatusPill tone="warn">Change requested</StatusPill>}
                            {(() => {
                              const pay = paymentPill(event, false);
                              return pay && <StatusPill tone={pay.tone}>{/^overdue$/i.test(pay.label) ? 'Payment Overdue' : pay.label}</StatusPill>;
                            })()}
                            {invoice.sent_at && (invoice.email_opened_at || invoice.workflow_status !== 'sent') && (
                              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                {invoice.email_opened_at ? <><MailOpen className="h-3 w-3" aria-hidden="true" /> Opened</> : <><Mail className="h-3 w-3" aria-hidden="true" /> Sent</>}
                              </span>
                            )}
                            {invoice.viewed_at && (
                              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                <Globe className="h-3 w-3" aria-hidden="true" /> Viewed
                              </span>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-muted-foreground">No estimate yet</span>
                        )}
                      </div>

                      {/* One labelled main action, everything else under More (touch has no hover, so no icon-only buttons) */}
                      <div className="mt-auto grid grid-cols-2 gap-2 pt-3 border-t">
                        {renderPrimary(event, 'card')}
                        <EventRowMenu layout="card" title={event.contact_name} actions={rowActions(event)} />
                      </div>
                    </div>
                  );
                })}
              </div>
              {/* Desktop (1024px and up): table. Customer takes the spare width; Submitted joins at 1200px, Invoice # at 1340px, so it never scrolls sideways */}
              <div className="hidden lg:block">
              <Table className="[&_th]:px-3 [&_td]:px-3 [&_th]:whitespace-nowrap">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <SortableTableHead label="Event Date" sortKey="date" currentSortBy={sortBy} currentSortOrder={sortOrder} onSort={handleSort} />
                    <SortableTableHead label="Customer" sortKey="name" currentSortBy={sortBy} currentSortOrder={sortOrder} onSort={handleSort} className="w-full" />
                    <SortableTableHead label="Status" sortKey="status" currentSortBy={sortBy} currentSortOrder={sortOrder} onSort={handleSort} />
                    <SortableTableHead label="Payment" sortKey="payment_status" currentSortBy={sortBy} currentSortOrder={sortOrder} onSort={handleSort} />
                    <SortableTableHead label="Invoice #" sortKey="invoice" currentSortBy={sortBy} currentSortOrder={sortOrder} onSort={handleSort} className="hidden min-[1340px]:table-cell" />
                    <SortableTableHead label="Total" sortKey="total" currentSortBy={sortBy} currentSortOrder={sortOrder} onSort={handleSort} align="right" />
                    <SortableTableHead label="Submitted" sortKey="submitted" currentSortBy={sortBy} currentSortOrder={sortOrder} onSort={handleSort} className="hidden min-[1200px]:table-cell" />
                    <TableHead><span className="sr-only">Actions</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                {paginatedEvents.map((event) => {
                  const invoice = event.invoice;
                  const snap = invoice ? snapshots.get(invoice.id) : undefined;
                  const owed = snap && invoice && !isPreApproval(invoice.workflow_status) ? snap.balanceCents : 0;
                  const pay = paymentPill(event, true);

                  return (
                    <TableRow
                      key={event.id}
                      className="cursor-pointer hover:bg-muted/40"
                      onClick={() => navigate(`/admin/event/${event.id}`)}
                    >
                      <TableCell className="font-medium whitespace-nowrap tabular-nums">
                        {format(parseDateFromLocalString(event.event_date), 'MMM d, yyyy')}
                      </TableCell>
                      <TableCell className="w-full max-w-0">
                        <div className="flex items-center gap-1.5">
                          <p className="font-medium truncate">{event.contact_name}</p>
                          {isMilitaryEvent(event.event_type) && (
                            <Badge className={getMilitaryBadgeStyles().className + " shrink-0 text-[10px] px-1 py-0"}>
                              <Shield className="h-2.5 w-2.5 mr-0.5" />
                              Military
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate" title={`${event.event_name} · ${event.email}`}>
                          {event.event_name} · {event.guest_count} guests
                        </p>
                        {buzzLine(event.id) && (
                          <p className="flex items-center gap-1 truncate text-xs text-muted-foreground" title={BUZZ_HINT}>
                            <Globe className="h-3 w-3 shrink-0" aria-hidden="true" />
                            <span className="truncate"><span className="sr-only">After the event: </span>{buzzLine(event.id)}</span>
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <StatusPill tone={statusTone(event.workflow_status)}>{formatStatus(event.workflow_status)}</StatusPill>
                        {invoice && changes.invoiceIds.has(invoice.id) && (
                          <StatusPill tone="warn" className="mt-1 flex w-fit" title="The customer asked for a change. Open Change requests at the top to answer.">Change requested</StatusPill>
                        )}
                      </TableCell>
                      <TableCell>
                        {pay ? <StatusPill tone={pay.tone} title={pay.title}>{pay.label}</StatusPill> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                      <TableCell className="hidden min-[1340px]:table-cell whitespace-nowrap">
                        {invoice?.invoice_number ? (
                          <span className="font-mono text-xs text-muted-foreground">{invoice.invoice_number}</span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
                        {invoice ? (
                          <>
                            <p className="font-medium">{formatCurrency(invoice.total_amount)}</p>
                            {owed > 0 && (
                              <p className={`text-xs ${getOverdueInfo(snap, invoice.workflow_status, event.event_date) ? 'text-destructive' : 'text-muted-foreground'}`}>
                                {formatCurrency(owed)} due
                              </p>
                            )}
                          </>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="hidden min-[1200px]:table-cell text-muted-foreground whitespace-nowrap">
                        <p>{formatDateTimeShortET(event.created_at!)}</p>
                        {event.updated_at && event.updated_at !== event.created_at && (
                          <p className="text-xs">Edited {formatDateTimeShortET(event.updated_at)}</p>
                        )}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          {renderPrimary(event, 'row')}
                          <EventRowMenu layout="row" title={event.contact_name} actions={rowActions(event)} />
                        </div>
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
