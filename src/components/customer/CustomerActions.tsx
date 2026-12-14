import { getDocumentLabel } from '@/utils/documentLabel';
import { useState, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { ChangeRequestModal } from './ChangeRequestModal';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { CheckCircle, MessageSquare, Loader2, Download } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CustomerActionsProps {
  invoiceId: string;
  customerEmail: string;
  status: string;
  quoteRequestId?: string;
  amountPaid?: number;
  onStatusChange?: () => void;
  autoApprove?: boolean;
  /** 'stacked' forces one column; 'bar' is side by side in the phone bottom bar and one column from lg */
  layout?: 'auto' | 'stacked' | 'bar';
  /** Customer access token for secure edge function calls */
  accessToken?: string;
  /** Invoice number for PDF filename */
  invoiceNumber?: string;
  /** Lets the page open the change-request dialog itself (email links); the dialog lives only here */
  changesOpen?: boolean;
  onChangesOpenChange?: (open: boolean) => void;
}

/** Standalone PDF Download Button for center panel use */
export function DownloadPdfButton({ 
  invoiceId, 
  invoiceNumber, 
  accessToken,
  status,
}: {
  invoiceId: string;
  invoiceNumber?: string;
  accessToken?: string;
  status?: string;
}) {
  const docLabel = getDocumentLabel(status);
  const [isDownloading, setIsDownloading] = useState(false);
  const { toast } = useToast();

  const handleDownloadPdf = async () => {
    if (!accessToken) {
      toast({
        title: 'Download Error',
        description: 'Missing access credentials. Please use the link from your email.',
        variant: 'destructive',
      });
      return;
    }

    setIsDownloading(true);
    try {
      const { data, error } = await supabase.functions.invoke('generate-invoice-pdf', {
        body: { invoice_id: invoiceId, token: accessToken }
      });

      if (error) throw error;
      if (!data?.pdf_base64) throw new Error('No PDF generated');

      // Convert base64 to blob and trigger download
      const binaryString = atob(data.pdf_base64);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);

      const a = document.createElement('a');
      a.href = url;
      a.download = `${docLabel.file}-${invoiceNumber || 'document'}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      toast({ title: 'PDF Downloaded', description: `Your ${docLabel.short.toLowerCase()} has been saved.` });
    } catch (err: any) {
      console.error('PDF download error:', err);
      toast({
        title: 'Download Failed',
        description: 'Unable to download PDF. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsDownloading(false);
    }
  };

  return (
    <Button 
      variant="ghost" 
      onClick={handleDownloadPdf} 
      disabled={isDownloading} 
      className="w-full text-muted-foreground hover:text-foreground"
    >
      {isDownloading ? (
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
      ) : (
        <Download className="mr-2 h-4 w-4" />
      )}
      {isDownloading ? 'Generating...' : `Download ${docLabel.short} PDF`}
    </Button>
  );
}

export function CustomerActions({
  invoiceId,
  customerEmail,
  status,
  quoteRequestId,
  amountPaid = 0,
  onStatusChange,
  autoApprove = false,
  layout = 'auto',
  accessToken,
  invoiceNumber,
  changesOpen,
  onChangesOpenChange,
}: CustomerActionsProps) {
  const [isApproving, setIsApproving] = useState(false);
  const [localOpen, setLocalOpen] = useState(false);
  const showChangeModal = changesOpen ?? localOpen;
  const setShowChangeModal = onChangesOpenChange ?? setLocalOpen;
  const { toast } = useToast();
  const autoApproveTriggered = useRef(false);

  // Determine if actions should be disabled based on status
  const isActionable = ['sent', 'viewed'].includes(status);
  const isAlreadyApproved = ['approved', 'paid', 'partially_paid', 'payment_pending'].includes(status);
  // Allow change requests until payment starts (even after approval)
  const canRequestChanges = ['sent', 'viewed', 'approved', 'payment_pending'].includes(status) && amountPaid === 0;

  const handleApprove = async () => {
    if (!accessToken) {
      toast({
        title: 'Approval Error',
        description: 'Missing access credentials. Please use the link from your email.',
        variant: 'destructive',
      });
      return;
    }

    setIsApproving(true);
    try {
      // Use the edge function which has proper permissions (bypasses RLS)
      const { data, error } = await supabase.functions.invoke('approve-estimate', {
        body: { token: accessToken }
      });

      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || 'Approval failed');

      toast({
        title: data?.alreadyApproved ? 'Already Approved' : 'Estimate Approved!',
        description: data?.alreadyApproved
          ? 'Your estimate was already approved.'
          : 'Your payment options are now available below.',
      });

      onStatusChange?.();
    } catch (error) {
      console.error('Failed to approve estimate:', error);
      toast({
        title: 'Approval Failed',
        description: 'Unable to approve. Please try again or contact us at (843) 970-0265.',
        variant: 'destructive',
      });
    } finally {
      setIsApproving(false);
    }
  };

  // Handle auto-approve from email link
  useEffect(() => {
    if (autoApprove && isActionable && !autoApproveTriggered.current) {
      autoApproveTriggered.current = true;
      // Small delay to ensure UI is ready
      setTimeout(() => handleApprove(), 100);
    }
  }, [autoApprove, isActionable]);

  const changeModal = (
    <ChangeRequestModal
      open={showChangeModal}
      onOpenChange={setShowChangeModal}
      invoiceId={invoiceId}
      customerEmail={customerEmail}
      accessToken={accessToken}
      onSuccess={onStatusChange}
    />
  );

  // Show approved state with optional change request button
  if (isAlreadyApproved) {
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2 rounded-lg border border-border px-4 py-3">
          <CheckCircle className="h-5 w-5 shrink-0 text-success" />
          <span className="font-medium text-foreground">
            {amountPaid > 0 ? 'Invoice Confirmed' : 'Estimate Approved'}
          </span>
        </div>
        
        {/* Allow change requests until payment starts */}
        {canRequestChanges && (
          <Button
            variant="outline"
            onClick={() => setShowChangeModal(true)}
            size="lg"
            className="w-full"
          >
            <MessageSquare className="mr-2 h-4 w-4" />
            Request Changes
          </Button>
        )}
{changeModal}
      </div>
    );
  }

  if (!isActionable) {
    return changeModal;
  }

  const touchBtn = "h-12 min-h-[48px] w-full px-2 sm:px-4 text-sm font-semibold whitespace-nowrap touch-manipulation [&_svg]:shrink-0";

  return (
    <>
      <div className={cn(
        "grid gap-3",
        layout === 'stacked' ? "grid-cols-1" : layout === 'bar' ? "grid-cols-[1.35fr_1fr] lg:grid-cols-1" : "grid-cols-1 min-[360px]:grid-cols-2"
      )}>
        <Button
          onClick={handleApprove}
          disabled={isApproving}
          className={cn(touchBtn, "bg-success text-success-foreground hover:bg-success/90")}
        >
          {isApproving ? (
            <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
          ) : (
            <CheckCircle className="mr-1.5 h-4 w-4" />
          )}
          <span className="truncate">Approve<span className="hidden min-[400px]:inline"> Estimate</span></span>
        </Button>

        <Button
          variant="outline"
          onClick={() => setShowChangeModal(true)}
          className={touchBtn}
        >
          <MessageSquare className="mr-1.5 h-4 w-4" />
          <span className="truncate"><span className="hidden min-[400px]:inline">Request </span>Changes</span>
        </Button>
      </div>
{changeModal}
    </>
  );
}
