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
  issuerReference?: { label: string; value: string }[];
  disclaimer?: string | null;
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
    'It may help to check the card details and billing ZIP code, then try again.',
    'You are also welcome to use a different card.',
    "We're glad to help however we can: (843) 970-0265 or soultrainseatery@gmail.com.",
  ];
  const reference = details?.issuerReference ?? [];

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
          Stripe also reported that the billing ZIP code entered did not match the one on file with the card issuer.
        </p>
      )}

      <section aria-labelledby="next-title">
        <h2 id="next-title" className={receiptSectionTitle}>A few things that may help</h2>
        <ol className="mt-3 space-y-3 text-sm text-foreground">
          {actions.map((step, idx) => (
            <li key={idx} className="flex gap-3">
              <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{idx + 1}.</span>
              <span className="leading-relaxed">{step}</span>
            </li>
          ))}
        </ol>
      </section>

      {reference.length > 0 && (
        <section aria-labelledby="issuer-title">
          <h2 id="issuer-title" className={receiptSectionTitle}>If you contact your card issuer</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Card issuers often ask what a payment was for. These details may be useful to have on hand.
          </p>
          <dl className="mt-4 divide-y divide-border border-y border-border text-sm">
            {reference.map((fact) => (
              <div key={fact.label} className="flex items-baseline justify-between gap-4 py-2.5">
                <dt className="shrink-0 text-muted-foreground">{fact.label}</dt>
                <dd className="min-w-0 text-right font-medium text-foreground tabular-nums break-words">{fact.value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-xs text-muted-foreground">
            The name shown on your card statement may read slightly differently.
          </p>
        </section>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Button onClick={handleRetry} size="lg" className="w-full">
          {token ? 'Return to your estimate' : 'Try payment again'}
        </Button>
        <Button asChild variant="outline" size="lg" className="w-full">
          <a href="tel:+18439700265">Call (843) 970-0265</a>
        </Button>
      </div>

      {details?.disclaimer && (
        <p className="text-xs leading-relaxed text-muted-foreground">{details.disclaimer}</p>
      )}

      {paymentType && (
        <p className="text-xs text-muted-foreground">Reference: {paymentType} payment attempt</p>
      )}
    </PortalReceipt>
  );
}
