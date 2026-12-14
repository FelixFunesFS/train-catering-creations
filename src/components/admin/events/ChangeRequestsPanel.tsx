import { useState } from 'react';
import { format } from 'date-fns';
import { useChangeRequests, useUpdateChangeRequest } from '@/hooks/useChangeRequests';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Separator } from '@/components/ui/separator';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { CheckCircle, ChevronDown, Clock, Eye, XCircle, Loader2 } from 'lucide-react';

import { Json } from '@/integrations/supabase/types';
import { useUnlockPricing } from '@/components/admin/pricing/PricingAssistant';
import { useToast } from '@/hooks/use-toast';
import { describeRequestedChanges } from '@/lib/changeRequestSummary';

interface ChangeRequest {
  id: string;
  customer_email: string;
  request_type: string;
  requested_changes: Json;
  customer_comments: string | null;
  workflow_status: string;
  priority: string;
  created_at: string;
  admin_response: string | null;
  invoice_id: string | null;
}

interface ChangeRequestsPanelProps {
  /** Event name and customer for a request's invoice, plus where to open it. */
  eventFor?: (invoiceId: string | null) => { id: string; label: string } | undefined;
  onOpenEvent?: (eventId: string) => void;
}

/** Customer change requests, opened from the Events status row: waiting ones first, answered ones behind a toggle. */
export function ChangeRequestsPanel({ eventFor, onOpenEvent }: ChangeRequestsPanelProps) {
  const { data: requests, isLoading } = useChangeRequests();
  const updateRequest = useUpdateChangeRequest();
  
  const [selectedRequest, setSelectedRequest] = useState<ChangeRequest | null>(null);
  const [adminResponse, setAdminResponse] = useState('');
  const [showResolved, setShowResolved] = useState(false);
  const unlockPricing = useUnlockPricing();
  const { toast } = useToast();

  const pendingRequests = requests?.filter(r => r.workflow_status === 'pending') || [];
  const otherRequests = requests?.filter(r => r.workflow_status !== 'pending') || [];

  const handleApprove = async () => {
    if (!selectedRequest) return;
    
    await updateRequest.mutateAsync({
      id: selectedRequest.id,
      updates: {
        workflow_status: 'approved',
        admin_response: adminResponse || 'Your request has been approved.',
        reviewed_at: new Date().toISOString(),
        reviewed_by: 'admin',
      },
    });
    
    setSelectedRequest(null);
    setAdminResponse('');
  };

  const handleReject = async () => {
    if (!selectedRequest || !adminResponse.trim()) return;
    
    await updateRequest.mutateAsync({
      id: selectedRequest.id,
      updates: {
        workflow_status: 'rejected',
        admin_response: adminResponse,
        reviewed_at: new Date().toISOString(),
        reviewed_by: 'admin',
      },
    });
    
    setSelectedRequest(null);
    setAdminResponse('');
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'pending':
        return <Badge variant="outline" ><Clock className="h-3 w-3 mr-1" />Pending</Badge>;
      case 'approved':
        return <Badge variant="outline" ><CheckCircle className="h-3 w-3 mr-1 text-success" />Approved</Badge>;
      case 'rejected':
        return <Badge variant="outline" className="text-destructive"><XCircle className="h-3 w-3 mr-1" />Rejected</Badge>;
      default:
        return <Badge variant="outline">{status}</Badge>;
    }
  };

  const getRequestTypeLabel = (type: string) => {
    const labels: Record<string, string> = {
      'modification': 'Menu/Service Change',
      'date_change': 'Date Change',
      'guest_count': 'Guest Count Change',
      'cancellation': 'Cancellation Request',
    };
    return labels[type] || type;
  };

  const renderRequestCard = (request: ChangeRequest) => {
    const event = eventFor?.(request.invoice_id);
    return (
    <Card key={request.id} className="hover:bg-muted/40 transition-colors">
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-2">
              {getStatusBadge(request.workflow_status)}
              <Badge variant="secondary">{getRequestTypeLabel(request.request_type)}</Badge>
            </div>
            
            <p className="font-medium text-sm break-words">{event?.label ?? request.customer_email}</p>
            {event && <p className="text-xs text-muted-foreground truncate">{request.customer_email}</p>}
            <p className="text-xs text-muted-foreground mt-1">
              {format(new Date(request.created_at), 'MMM d, yyyy h:mm a')}
            </p>
            
            {request.customer_comments && (
              <p className="text-sm mt-2 text-muted-foreground line-clamp-2">
                "{request.customer_comments}"
              </p>
            )}
          </div>
          
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            {event && onOpenEvent && (
              <Button variant="ghost" size="sm" className="[@media(pointer:coarse)]:h-10" onClick={() => onOpenEvent(event.id)}>
                Open event
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className="[@media(pointer:coarse)]:h-10"
              onClick={() => {
                setSelectedRequest(request);
                setAdminResponse(request.admin_response || '');
              }}
            >
              <Eye className="h-4 w-4 mr-1" />
              Review
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
    );
  };

  if (isLoading || !requests?.length) return null;

  return (
    <div className="space-y-4">
      {pendingRequests.length > 0 && (
        <div className="space-y-3">
          {pendingRequests.map(renderRequestCard)}
        </div>
      )}

      {otherRequests.length > 0 && (
        <section>
          <Button
            variant="ghost"
            size="sm"
            className="-ml-2 min-h-[44px] text-muted-foreground lg:min-h-0"
            aria-expanded={showResolved}
            onClick={() => setShowResolved(v => !v)}
          >
            <ChevronDown className={`mr-1 h-4 w-4 transition-transform ${showResolved ? 'rotate-180' : ''}`} />
            {showResolved ? 'Hide' : 'Show'} answered change requests ({otherRequests.length})
          </Button>
          {showResolved && (
            <div className="mt-2 space-y-3">
              {otherRequests.map(renderRequestCard)}
            </div>
          )}
        </section>
      )}

      {/* Review Dialog */}
      {selectedRequest && (
        <Dialog open onOpenChange={() => setSelectedRequest(null)}>
          <DialogContent className="w-[calc(100vw-1rem)] sm:max-w-lg max-h-[90vh] overflow-y-auto p-4 sm:p-6">
            <DialogHeader>
              <DialogTitle>Review change request</DialogTitle>
            </DialogHeader>
            
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                {getStatusBadge(selectedRequest.workflow_status)}
                <Badge variant="secondary">{getRequestTypeLabel(selectedRequest.request_type)}</Badge>
              </div>

              <div className="text-sm">
                <p className="font-medium break-words">
                  {eventFor?.(selectedRequest.invoice_id)?.label ?? selectedRequest.customer_email}
                </p>
                <p className="text-muted-foreground break-all">{selectedRequest.customer_email}</p>
                <p className="text-muted-foreground">
                  Sent {format(new Date(selectedRequest.created_at), 'MMMM d, yyyy')} at {format(new Date(selectedRequest.created_at), 'h:mm a')}
                </p>
              </div>

              {selectedRequest.customer_comments?.trim() && (
                <div>
                  <p className="text-sm font-medium mb-1.5">What the customer wrote</p>
                  <p className="text-sm leading-relaxed whitespace-pre-line break-words border-l-2 border-border pl-3">
                    {selectedRequest.customer_comments.trim()}
                  </p>
                </div>
              )}

              {(() => {
                const lines = describeRequestedChanges(selectedRequest.requested_changes, selectedRequest.customer_comments);
                if (!lines.length) return null;
                return (
                  <div>
                    <p className="text-sm font-medium mb-1.5">Requested changes</p>
                    <ul className="space-y-1 text-sm list-disc pl-5">
                      {lines.map((line, i) => <li key={i} className="break-words">{line}</li>)}
                    </ul>
                  </div>
                );
              })()}

              {selectedRequest.invoice_id && selectedRequest.workflow_status === 'pending' && (
                <Button
                  variant="outline"
                  className="w-full min-h-[44px]"
                  onClick={async () => {
                    try {
                      await unlockPricing(selectedRequest.invoice_id!);
                      toast({ title: 'Pricing unlocked', description: 'Open the estimate and tap Suggest Pricing.' });
                    } catch (e: any) {
                      toast({ title: 'Could not unlock', description: e.message, variant: 'destructive' });
                    }
                  }}
                >
                  Unlock pricing for revision
                </Button>
              )}

              <Separator />

              <div>
                <p className="text-sm font-medium mb-2">Your reply to the customer</p>
                <Textarea
                  value={adminResponse}
                  onChange={(e) => setAdminResponse(e.target.value)}
                  placeholder="Write your reply. Required if you decline."
                  rows={3}
                  disabled={selectedRequest.workflow_status !== 'pending'}
                />
              </div>
            </div>

            <DialogFooter>
              {selectedRequest.workflow_status === 'pending' ? (
                <>
                  <Button 
                    variant="outline" 
                    onClick={handleReject}
                    disabled={!adminResponse.trim() || updateRequest.isPending}
                  >
                    <XCircle className="h-4 w-4 mr-2" />
                    Decline
                  </Button>
                  <Button 
                    onClick={handleApprove}
                    disabled={updateRequest.isPending}
                  >
                    {updateRequest.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    <CheckCircle className="h-4 w-4 mr-2" />
                    Approve
                  </Button>
                </>
              ) : (
                <Button variant="outline" onClick={() => setSelectedRequest(null)}>
                  Close
                </Button>
              )}
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
