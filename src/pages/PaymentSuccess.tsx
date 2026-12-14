import { useEffect, useState } from 'react';
import { useSearchParams, useNavigate, Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { CheckCircle2, Loader2 } from 'lucide-react';
import { formatCurrency } from '@/utils/formatters';
import { PortalReceipt, receiptSectionTitle } from '@/components/customer/PortalReceipt';

interface PaymentDetails {
  payment_status: string;
  transaction_id: string;
  invoice_id: string;
  amount_total: number;
  payment_type?: string;
  is_fully_paid?: boolean;
  total_paid?: number;
  invoice_total?: number;
}

export default function PaymentSuccess() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [paymentDetails, setPaymentDetails] = useState<PaymentDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const sessionId = searchParams.get('session_id');
  const urlPaymentType = searchParams.get('type') || 'deposit';
  const token = searchParams.get('token') || sessionStorage.getItem('customerAccessToken');

  useEffect(() => {
    if (sessionId) {
      verifyPayment();
    } else {
      setLoading(false);
    }
  }, [sessionId]);

  const verifyPayment = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke('verify-payment', {
        body: { session_id: sessionId, access_token: token }
      });

      if (error) throw error;

      setPaymentDetails(data);
    } catch (error: any) {
      console.error('Error verifying payment:', error);
      setError(error.message || 'Failed to verify payment');
    } finally {
      setLoading(false);
    }
  };

  const viewEstimate = () => navigate(`/estimate?token=${encodeURIComponent(token as string)}`);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center" role="status">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-muted-foreground" />
          <p className="text-muted-foreground">Confirming your payment...</p>
        </div>
      </div>
    );
  }

  if (error && sessionId) {
    return (
      <PortalReceipt
        title="We couldn't confirm your payment yet"
        lead="This doesn't mean your payment failed. Please don't pay again: check your email for a receipt, or call us and we'll confirm it for you."
      >
        <p className="border-l-2 border-gold pl-4 text-sm text-muted-foreground break-words" role="alert">{error}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {token && <Button size="lg" className="w-full" onClick={viewEstimate}>Back to your estimate</Button>}
          <Button asChild size="lg" variant="outline" className="w-full">
            <a href="tel:+18439700265">Call (843) 970-0265</a>
          </Button>
        </div>
      </PortalReceipt>
    );
  }

  // Derive display state from backend data, falling back to URL params
  const isFullyPaid = paymentDetails?.is_fully_paid ?? false;
  const effectivePaymentType = paymentDetails?.payment_type || urlPaymentType;
  const isDeposit = effectivePaymentType === 'deposit' && !isFullyPaid;
  const remainingBalance = paymentDetails
    ? (paymentDetails.invoice_total ?? 0) - (paymentDetails.total_paid ?? 0)
    : null;

  const title = isFullyPaid
    ? 'Your event is fully paid and confirmed'
    : isDeposit
      ? 'Your event date is now secured'
      : 'Your payment has been received';
  const lead = isFullyPaid
    ? "Thank you! Everything is settled, and our family can't wait to cook for yours."
    : isDeposit
      ? "Thank you! Your deposit has been processed. You'll receive a service agreement by email within 24 hours for your digital signature."
      : 'Thank you! Your payment has been received and your payment plan is up to date.';
  const nextSteps = isFullyPaid
    ? ['Your event is fully paid and confirmed', 'Final details confirmation 1 week before your event', 'Menu and guest count finalization']
    : isDeposit
      ? ['Service agreement sent for your signature', 'Remaining payment schedule available on your estimate page', 'Final details confirmation 1 week before your event']
      : ['Updated payment schedule available on your estimate page', 'Final details confirmation 1 week before your event', 'Full confirmation once the final balance is received'];

  const row = 'flex items-baseline justify-between gap-4 py-3';

  return (
    <PortalReceipt eyebrow="Payment received" title={title} lead={lead}>
      {paymentDetails && (
        <section aria-labelledby="receipt-title">
          <h2 id="receipt-title" className={receiptSectionTitle}>Receipt</h2>
          <dl className="mt-3 divide-y divide-border border-y border-border text-sm">
            <div className={row}>
              <dt className="text-muted-foreground">Paid today</dt>
              <dd className="flex items-center gap-2 text-lg font-semibold tabular-nums text-foreground">
                <CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />
                {formatCurrency(paymentDetails.amount_total)}
              </dd>
            </div>
            {remainingBalance !== null && remainingBalance > 0 && !isFullyPaid && (
              <div className={row}>
                <dt className="text-muted-foreground">Remaining balance</dt>
                <dd className="font-medium tabular-nums text-foreground">{formatCurrency(remainingBalance)}</dd>
              </div>
            )}
            {isFullyPaid && (
              <div className={row}>
                <dt className="text-muted-foreground">Remaining balance</dt>
                <dd className="font-medium text-success">Paid in full</dd>
              </div>
            )}
            {paymentDetails.transaction_id && (
              <div className={`${row} max-sm:flex-col max-sm:gap-1`}>
                <dt className="text-muted-foreground">Reference</dt>
                <dd className="min-w-0 font-mono text-xs text-muted-foreground break-all sm:text-right">{paymentDetails.transaction_id}</dd>
              </div>
            )}
          </dl>
          <p className="mt-3 text-sm text-muted-foreground">A confirmation has been sent to your email address.</p>
        </section>
      )}

      <section aria-labelledby="next-title">
        <h2 id="next-title" className={receiptSectionTitle}>What happens next</h2>
        <ol className="mt-3 space-y-3 text-sm text-foreground">
          {nextSteps.map((step, idx) => (
            <li key={step} className="flex gap-3">
              <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{idx + 1}.</span>
              <span className="leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        {token && <Button size="lg" className="w-full" onClick={viewEstimate}>View your estimate</Button>}
        <Button asChild size="lg" variant="outline" className="w-full">
          <Link to="/">Visit soultrainseatery.com</Link>
        </Button>
      </div>
    </PortalReceipt>
  );
}
