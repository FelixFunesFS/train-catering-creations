import { useMemo, useState, useEffect, useRef } from 'react';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { format, formatDistanceToNow } from 'date-fns';
import { useNavigate } from 'react-router-dom';
import { useQuotes, useUpdateQuoteStatus } from '@/hooks/useQuotes';
import { parseDateFromLocalString } from '@/utils/dateHelpers';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Inbox, Clock, ArrowRight, Loader2, Users, MapPin, XCircle, ChevronDown } from 'lucide-react';
import { ListSearchInput, matchesSearch } from '../ListSearchInput';
import { Database } from '@/integrations/supabase/types';

type QuoteRequest = Database['public']['Tables']['quote_requests']['Row'];

const statusColors: Record<string, string> = {
  pending: 'text-yellow-700 border-yellow-500/20',
  under_review: 'bg-blue-500/10 text-blue-700 border-blue-500/20',
};

function formatStatus(status: string): string {
  return status.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
}

interface SubmissionsCardProps {
  onEventClick?: (event: QuoteRequest) => void;
}

export function SubmissionsCard({ onEventClick }: SubmissionsCardProps) {
  const navigate = useNavigate();
  
  const { data: quotes, isLoading } = useQuotes();
  const updateStatus = useUpdateQuoteStatus();

  const [pendingCancel, setPendingCancel] = useState<QuoteRequest | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('admin.submissions.expanded');
      if (saved !== null) return saved !== 'false';
      return !window.matchMedia('(max-width: 640px)').matches;
    } catch { return true; }
  });
  const toggleExpanded = () => setExpanded(v => {
    try { localStorage.setItem('admin.submissions.expanded', String(!v)); } catch {}
    return !v;
  });

  const handleCancel = (e: React.MouseEvent, event: QuoteRequest) => {
    e.preventDefault();
    e.stopPropagation();
    setPendingCancel(event);
  };

  const confirmCancel = async () => {
    const event = pendingCancel;
    setPendingCancel(null);
    if (!event) return;
    setCancellingId(event.id);
    try {
      await updateStatus.mutateAsync({ quoteId: event.id, status: 'cancelled', reason: 'Dismissed from New Submissions' });
    } catch {
      // error toast is shown by the mutation hook
    } finally {
      setCancellingId(null);
    }
  };

  // Filter for pending and under_review only
  const submissions = useMemo(() => {
    if (!quotes) return [];
    return quotes
      .filter(q => q.workflow_status === 'pending' || q.workflow_status === 'under_review')
      .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
  }, [quotes]);

  const handleClick = (event: QuoteRequest) => {
    if (onEventClick) {
      onEventClick(event);
    } else {
      navigate(`/admin/event/${event.id}`);
    }
  };

  const submissionCount = submissions.length;

  // Auto-expand when a new submission arrives
  const prevCount = useRef<number | null>(null);
  useEffect(() => {
    if (prevCount.current !== null && submissionCount > prevCount.current) setExpanded(true);
    prevCount.current = submissionCount;
  }, [submissionCount]);
  const latest = submissions[0];
  const visible = submissions.filter((q: any) => matchesSearch(search, [q.contact_name, q.email, q.phone, q.event_name, q.location, q.event_type]));

  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <Inbox className="h-5 w-5 text-muted-foreground" />
            New Submissions
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    );
  }

  if (submissionCount === 0) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-lg flex items-center gap-2">
            <Inbox className="h-5 w-5 text-success" />
            New Submissions
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground text-center py-4">
            No new submissions — all caught up!
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="p-0">
        <button
          type="button"
          onClick={toggleExpanded}
          aria-expanded={expanded}
          className="w-full flex items-center justify-between gap-3 p-4 sm:px-6 text-left min-h-[56px]"
        >
          <div className="min-w-0">
            <CardTitle className="text-lg flex items-center gap-2">
              <Inbox className="h-5 w-5 shrink-0" />
              New Submissions
              <Badge variant="secondary">
                {submissionCount}
              </Badge>
            </CardTitle>
            {!expanded && latest && (
              <p className="text-xs text-muted-foreground truncate mt-1">
                Latest: {latest.contact_name} · {latest.event_name} ({format(parseDateFromLocalString(latest.event_date), 'MMM d')})
              </p>
            )}
          </div>
          <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground shrink-0">
            {expanded ? 'Hide' : 'Show'}
            <ChevronDown className={`h-5 w-5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
          </span>
        </button>
      </CardHeader>
      {expanded && (
      <CardContent className="p-3 sm:p-6">
        {submissionCount > 3 && (
          <ListSearchInput className="mb-3" value={search} onChange={setSearch} placeholder="Search name, email, phone, event" />
        )}
        {visible.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-4">No submissions match "{search}".</p>
        )}
        {/* Phone and tablet (below 1024px): cards, two-up from 768px */}
          <div className="grid gap-3 md:grid-cols-2 lg:hidden">
            {visible.map((event) => (
              <div
                key={event.id}
                className="flex flex-col p-4 border rounded-lg bg-card active:bg-muted/50 transition-colors cursor-pointer"
                onClick={() => handleClick(event)}
              >
                <div className="flex justify-between items-start mb-2">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium truncate">{event.contact_name}</p>
                    <p className="text-sm text-muted-foreground truncate">{event.event_name}</p>
                  </div>
                  <Badge 
                    variant="outline" 
                    className={`shrink-0 ml-2 text-xs ${statusColors[event.workflow_status] || ''}`}
                  >
                    {formatStatus(event.workflow_status)}
                  </Badge>
                </div>
                
                <div className="flex items-center gap-2 text-sm text-muted-foreground mb-2">
                  <Clock className="h-3.5 w-3.5" />
                  <span className="font-medium text-foreground">
                    {formatDistanceToNow(new Date(event.created_at!), { addSuffix: true })}
                  </span>
                </div>
                
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span>{format(parseDateFromLocalString(event.event_date), 'MMM d, yyyy')}</span>
                  <span className="flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {event.guest_count}
                  </span>
                </div>
                <div className="mt-auto pt-3 flex justify-end">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-10 text-xs font-medium gap-1.5 px-3 text-muted-foreground hover:text-destructive"
                    onClick={(e) => handleCancel(e, event)}
                    disabled={cancellingId === event.id}
                    aria-label={`Cancel submission from ${event.contact_name}`}
                  >
                    <XCircle className="h-4 w-4" />
                    Cancel
                  </Button>
                </div>
              </div>
            ))}
          </div>
          {/* Desktop (1024px and up): table */}
          <div className="hidden lg:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-[140px]">
                  <span className="flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" />
                    Submitted
                  </span>
                </TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>Event</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-center">Guests</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-[180px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((event) => (
                <TableRow 
                  key={event.id} 
                  className="cursor-pointer hover:bg-muted/50"
                  onClick={() => handleClick(event)}
                >
                  <TableCell>
                    <span className="flex items-center gap-1.5 font-medium text-sm">
                      {formatDistanceToNow(new Date(event.created_at!), { addSuffix: true })}
                    </span>
                  </TableCell>
                  <TableCell>
                    <div>
                      <p className="font-medium">{event.contact_name}</p>
                      <p className="text-xs text-muted-foreground">{event.email}</p>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div>
                      <p className="font-medium">{event.event_name}</p>
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {format(parseDateFromLocalString(event.event_date), 'MMM d, yyyy')}
                  </TableCell>
                  <TableCell className="text-center">
                    {event.guest_count}
                  </TableCell>
                  <TableCell>
                    <Badge 
                      variant="outline" 
                      className={statusColors[event.workflow_status] || ''}
                    >
                      {formatStatus(event.workflow_status)}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive hover:bg-destructive/10"
                      onClick={(e) => handleCancel(e, event)}
                      disabled={cancellingId === event.id}
                      title="Cancel submission (no email sent)"
                      aria-label={`Cancel submission from ${event.contact_name}`}
                    >
                      <XCircle className="h-4 w-4" />
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="sm" 
                      className="gap-1"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleClick(event);
                      }}
                    >
                      Review
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
      </CardContent>
      )}
      <AlertDialog open={!!pendingCancel} onOpenChange={(o) => !o && setPendingCancel(null)}>
        <AlertDialogContent onClick={(e) => e.stopPropagation()}>
          <AlertDialogHeader>
            <AlertDialogTitle>Cancel this submission?</AlertDialogTitle>
            <AlertDialogDescription>
              "{pendingCancel?.event_name}" for {pendingCancel?.contact_name} moves to the Cancelled tab. The customer will NOT be emailed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-[44px]">Keep it</AlertDialogCancel>
            <AlertDialogAction className="min-h-[44px] bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={confirmCancel}>
              Cancel submission
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
