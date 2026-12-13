import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { PortalReceipt, receiptSectionTitle } from '@/components/customer/PortalReceipt';
import { supabase } from '@/integrations/supabase/client';

interface FailureDetails {
  customerHeadline: string;
  customerExplanation: string;
  customerActions: string[];
  declineCode: string | null;
  zipMismatch: boolean;
}

export default function PaymentCanceled() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const sessionId = searchParams.get('session_id');
  const token = searchParams.get('token');
  const paymentType = searchParams.get('type');

  const [details, setDetails] = useState<FailureDetails | null>(null);
  const [loading, setLoading] = useState(Boolean(token && sessionId));

  useEffect(() => {
    let cancelled = false;
    async function fetchReason() {
      if (!token) return;
      try {
        const { data, error } = await supabase.functions.invoke('get-payment-failure-reason', {
          body: { session_id: sessionId, access_token: token },
        });
        if (cancelled) return;
        if (error) throw error;
        if (data) setDetails(data as FailureDetails);
      } catch (err) {
        console.error('[PaymentCanceled] Failed to fetch reason', err);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    fetchReason();
    return () => {
      cancelled = true;
    };
  }, [sessionId, token]);

  const handleRetry = () => {
    if (token) {
      navigate(`/estimate?token=${token}`);
    } else {
      window.history.back();
    }
  };

  const headline = details?.customerHeadline ?? 'Payment was not completed';
  const explanation =
    details?.customerExplanation ??
    'No charge was made to your account. Your event booking is still pending payment.';
  const actions = details?.customerActions ?? [
    'Verify your card details and billing ZIP code.',
    'Try again, or use a different card.',
    "Need help? Call Soul Train's Eatery at (843) 970-0265.",
  ];

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="text-center" role="status">
          <Loader2 className="h-8 w-8 animate-spin mx-auto mb-4 text-muted-foreground" />
          <p className="text-muted-foreground">Checking payment status...</p>
        </div>
      </div>
    );
  }

  return (
    <PortalReceipt eyebrow="No charge was made" title={headline} lead={explanation}>
      {details?.zipMismatch && (
        <p className="border-l-2 border-gold pl-4 text-sm text-foreground">
          <strong>Heads up:</strong> the billing ZIP code entered did not match the one on file with the card issuer.
        </p>
      )}

      <section aria-labelledby="next-title">
        <h2 id="next-title" className={receiptSectionTitle}>What to do next</h2>
        <ol className="mt-3 space-y-3 text-sm text-foreground">
          {actions.map((step, idx) => (
            <li key={idx} className="flex gap-3">
              <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{idx + 1}.</span>
              <span className="leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="grid gap-3 sm:grid-cols-2">
        <Button onClick={handleRetry} size="lg" className="w-full">
          {token ? 'Return to your estimate' : 'Try payment again'}
        </Button>
        <Button asChild variant="outline" size="lg" className="w-full">
          <a href="tel:+18439700265">Call (843) 970-0265</a>
        </Button>
      </div>

      {paymentType && (
        <p className="text-xs text-muted-foreground">Reference: {paymentType} payment attempt</p>
      )}
    </PortalReceipt>
  );
}
