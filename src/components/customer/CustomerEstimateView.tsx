import { getDocumentLabel } from '@/utils/documentLabel';
/**
 * SYNC: Customer Portal Estimate View
 * 
 * This file displays the customer-facing estimate in the portal.
 * Keep in sync with:
 * - supabase/functions/send-customer-portal-email/index.ts (estimate & approval emails)
 * - supabase/functions/generate-invoice-pdf/index.ts (PDF generation)
 * - supabase/functions/_shared/emailTemplates.ts (shared email components)
 * 
 * See CUSTOMER_DISPLAY_CHECKLIST.md for full sync requirements.
 */

import { useSearchParams } from 'react-router-dom';
import { useEffect, useMemo, useState } from 'react';
import { useEstimateAccess } from '@/hooks/useEstimateAccess';
import { EstimateLineItems } from './EstimateLineItems';
import { CustomerActions, DownloadPdfButton } from './CustomerActions';
import { PaymentCard } from './PaymentCard';
import { EventOverview } from './EventOverview';
import { StatusPill, toneFromClasses } from '@/components/admin/events/StatusPill';
import { StandardTermsAndConditions } from '@/components/shared/StandardTermsAndConditions';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Loader2, AlertCircle } from 'lucide-react';
import { formatDate, formatCurrency } from '@/utils/formatters';
import { calculatePaymentProgress, type Milestone } from '@/utils/paymentFormatters';
import { customerFacingNote } from '../../../supabase/functions/_shared/customerNote';
import { getEstimateStatus, getPaymentStatus, getNextUnpaidMilestone } from '@/utils/statusHelpers';

export function CustomerEstimateView() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const action = searchParams.get('action');
  const { loading, estimateData, error, refetch } = useEstimateAccess(token);
  const [showChangeModal, setShowChangeModal] = useState(false);
  const [autoActionTriggered, setAutoActionTriggered] = useState(false);
  const [shouldAutoApprove, setShouldAutoApprove] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  // Wide screens: once the navy heading has scrolled out of view, a slim summary bar takes its place.
  const [heroEl, setHeroEl] = useState<HTMLElement | null>(null);
  const [heroPassed, setHeroPassed] = useState(false);
  useEffect(() => {
    if (!heroEl) return;
    const io = new IntersectionObserver(([entry]) => setHeroPassed(!entry.isIntersecting), { rootMargin: '0px' });
    io.observe(heroEl);
    return () => io.disconnect();
  }, [heroEl]);

  // Prevent mobile "action=approve" links from re-triggering in reload/remount scenarios
  const autoApproveLockKey = useMemo(() => {
    if (!token) return null;
    return `st_portal_autoapprove:${token}`;
  }, [token]);

  // Calculate payment progress - MUST be before any early returns
  const amountPaid = useMemo(() => {
    if (!estimateData?.milestones) return 0;
    const { amountPaid: paid } = calculatePaymentProgress(estimateData.milestones as Milestone[], estimateData.totalPaid);
    return paid;
  }, [estimateData?.milestones, estimateData?.totalPaid]);

  // Handle action query params from email links
  useEffect(() => {
    if (!loading && estimateData && !autoActionTriggered) {
      if (action === 'changes') {
        setShowChangeModal(true);
        setAutoActionTriggered(true);
      }

      if (action === 'approve' && token) {
        const alreadyRan = autoApproveLockKey ? sessionStorage.getItem(autoApproveLockKey) === '1' : false;
        if (!alreadyRan) {
          if (autoApproveLockKey) sessionStorage.setItem(autoApproveLockKey, '1');
          try {
            window.history.replaceState({}, '', `/estimate?token=${encodeURIComponent(token)}`);
          } catch {
            // no-op
          }
          setShouldAutoApprove(true);
        }
        setAutoActionTriggered(true);
      }
    }
  }, [action, loading, estimateData, autoActionTriggered, token, autoApproveLockKey]);

  // Ensure auto-approve is a one-shot signal to CustomerActions
  useEffect(() => {
    if (!shouldAutoApprove) return;
    const t = window.setTimeout(() => setShouldAutoApprove(false), 0);
    return () => window.clearTimeout(t);
  }, [shouldAutoApprove]);

  // If we arrived from an approval flow, jump straight to payment.
  useEffect(() => {
    if (loading) return;
    if (!estimateData) return;
    if (window.location.hash !== '#payment') return;

    const el = document.getElementById('payment');
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [loading, estimateData]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-4">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
          <p className="text-muted-foreground">Loading your estimate...</p>
        </div>
      </div>
    );
  }

  if (error || !estimateData) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-lg border border-border bg-card p-6 text-center">
          <AlertCircle className="h-10 w-10 text-destructive mx-auto mb-4" />
          <h1 className="font-elegant text-xl mb-2">We couldn't open your estimate</h1>
          <p className="text-muted-foreground mb-4">
            {error === 'invalid_token'
              ? 'This link is invalid or has expired. Please contact us for a new link.'
              : 'Something went wrong while loading your estimate. Please try again.'}
          </p>
          <p className="text-sm text-muted-foreground">
            We're happy to help: call{' '}
            <a href="tel:+18439700265" className="text-foreground underline underline-offset-4">(843) 970-0265</a>
          </p>
        </div>
      </div>
    );
  }

  const { invoice, quote, lineItems, milestones } = estimateData;
  const isActionable = ['sent', 'viewed'].includes(invoice.workflow_status);
  const showPaymentFirst = ['approved', 'paid', 'partially_paid', 'payment_pending'].includes(invoice.workflow_status);
  const docTitle = getDocumentLabel(invoice.workflow_status).title.replace(/\s*\(.*\)\s*$/, '');
  const firstName = (quote.contact_name || '').trim().split(/\s+/)[0];
  const dualEntree =
    !!quote.both_proteins_available && Array.isArray(quote.proteins) && quote.proteins.length >= 2;

  // Only what the caterer wrote: automatic filler and the customer's own request are left out.
  const catererNote = customerFacingNote(invoice.notes);

  const estimateStatus = getEstimateStatus(invoice.workflow_status);
  const nextMilestone = getNextUnpaidMilestone(
    (milestones || []).map(m => ({
      milestone_type: (m as Milestone).milestone_type,
      status: (m as Milestone).status,
      due_date: (m as Milestone).due_date,
    }))
  );
  const paymentStatus = getPaymentStatus(invoice.workflow_status, nextMilestone?.milestone_type, nextMilestone?.due_date, quote.event_date);

  const jumpTo = (id: string) => {
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    document.getElementById(id)?.scrollIntoView({ behavior, block: 'start' });
  };
  const openTerms = () => setTermsOpen(true);
  const jumpLink = 'rounded px-2 py-1.5 text-sm text-navy-foreground/80 underline-offset-4 hover:text-navy-foreground hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold';
  const footerLink = 'inline-flex min-h-11 items-center rounded-sm underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';
  const textLink = 'rounded-sm underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';
  // The brand mark is drawn in gold from the logo's shape, so no brand red lands on the navy heading.
  const logoMark = (size: string) => (
    <span
      aria-hidden="true"
      className={`block shrink-0 bg-gold ${size}`}
      style={{
        mask: 'url(/lovable-uploads/e9a7fbdd-021d-4e32-9cdf-9a1f20d396e9.png) center / contain no-repeat',
        WebkitMask: 'url(/lovable-uploads/e9a7fbdd-021d-4e32-9cdf-9a1f20d396e9.png) center / contain no-repeat',
      }}
    />
  );

  const actionProps = {
    invoiceId: invoice.id,
    customerEmail: quote.email,
    status: invoice.workflow_status,
    quoteRequestId: invoice.quote_request_id,
    amountPaid,
    onStatusChange: refetch,
    accessToken: token,
    invoiceNumber: invoice.invoice_number,
    changesOpen: showChangeModal,
    onChangesOpenChange: setShowChangeModal,
  };
  const termsLine = (
    <p className="text-xs text-muted-foreground">
      By approving you agree to our{' '}
      <button type="button" onClick={openTerms} className={`${textLink} text-foreground`}>Terms & Conditions</button>.
      {' '}No payment is taken when you approve.
    </p>
  );
  const sectionTitle = 'font-elegant text-xl lg:text-2xl text-foreground';

  // One layout for every screen: a single column on phones and tablets, summary panels beside the menu from lg.
  // Below lg the two columns dissolve (`contents`) and `order-*` sets the reading order.
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <nav
        aria-label="Estimate sections"
        className={`hidden lg:block fixed inset-x-0 top-0 z-[60] bg-navy-dark text-navy-foreground border-b border-navy-foreground/10 transition-[transform,opacity,visibility] duration-300 ease-out motion-reduce:transition-none ${heroPassed ? 'translate-y-0 opacity-100' : 'invisible -translate-y-full opacity-0'}`}
      >
        <div className="mx-auto flex h-12 w-full max-w-6xl items-center gap-4 px-8">
          {logoMark('h-6 w-6')}
          <p className="min-w-0 flex-1 truncate text-sm">
            <span className="font-elegant text-base">{quote.contact_name || `Your ${docTitle}`}</span>
            <span className="text-navy-foreground/70"> · {quote.event_name} · {formatDate(quote.event_date)}</span>
          </p>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" className={jumpLink} onClick={() => jumpTo('portal-menu')}>Menu</button>
            <button type="button" className={jumpLink} onClick={() => jumpTo('payment')}>Payment</button>
            <button type="button" className={jumpLink} onClick={openTerms}>Terms</button>
          </div>
          <p className="shrink-0 text-sm text-navy-foreground/70">
            Total <span className="ml-1 font-semibold tabular-nums text-navy-foreground">{formatCurrency(invoice.total_amount)}</span>
          </p>
        </div>
      </nav>

      <header ref={setHeroEl} className="portal-heading bg-navy-dark text-navy-foreground">
        <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-6 lg:flex-row lg:items-center lg:gap-8 lg:px-8 lg:py-6">
          {/* Brand lockup: mark beside the name on phones, stacked above it from lg */}
          <div className="flex shrink-0 items-center gap-3 lg:flex-col lg:gap-1.5 lg:border-r lg:border-navy-foreground/15 lg:pr-8">
            {logoMark('h-9 w-9 lg:h-12 lg:w-12')}
            <p className="font-script text-2xl font-bold leading-none text-navy-foreground lg:text-[1.75rem] whitespace-nowrap">Soul Train's Eatery</p>
          </div>
          <div className="min-w-0">
          <h1 className="font-elegant text-2xl sm:text-3xl leading-tight text-balance">
            {firstName ? `Prepared for ${quote.contact_name}` : `Your ${docTitle}`}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-base text-navy-foreground/85 text-pretty">
              {quote.event_name} <span aria-hidden="true">·</span> {formatDate(quote.event_date)}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={toneFromClasses(estimateStatus.color)}>{docTitle} {estimateStatus.label.toLowerCase()}</StatusPill>
              {paymentStatus?.showBadge && (
                <StatusPill tone={toneFromClasses(paymentStatus.color)}>{paymentStatus.label}</StatusPill>
              )}
              {invoice.invoice_number && (
                <span className="text-xs text-navy-foreground/70 tabular-nums">No. {invoice.invoice_number}</span>
              )}
            </div>
          </div>
          </div>
        </div>
      </header>

      <div className={`flex-1 mx-auto w-full max-w-6xl px-4 lg:px-8 py-6 lg:pt-6 lg:pb-0`}>
        {/* Event at a glance: one full-width row of facts from lg, so the summary column holds only the decision and the payment plan */}
        <EventOverview quote={quote} titleClassName={sectionTitle} className="mb-6 lg:mb-8" />

        <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(320px,380px)_minmax(0,1fr)] lg:gap-12 lg:items-start">
          {/* From lg the summary column (decision, PDF, payment plan) stays in view under the slim bar (48px + 16px gap);
              on a short screen it scrolls on its own. */}
          <aside className="max-lg:contents lg:sticky lg:top-16 lg:max-h-[calc(100vh-80px)] lg:overflow-y-auto lg:overscroll-contain lg:flex lg:flex-col lg:gap-4 lg:[&>*]:shrink-0">
            {/* Decision bar: stays within thumb reach on phones and tablets, sits at the top of the summary column from lg */}
            {isActionable && (
              <div className="space-y-3 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-40 max-lg:border-t max-lg:border-border max-lg:bg-background/95 max-lg:backdrop-blur max-lg:px-4 max-lg:pt-3 max-lg:pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:space-y-3 lg:rounded-lg lg:border lg:border-border lg:bg-card lg:p-4">
                <div className="mx-auto flex w-full max-w-xl items-baseline justify-between gap-3">
                  <span className="text-sm text-muted-foreground">Estimate total</span>
                  <span className="text-lg lg:text-2xl font-semibold tabular-nums text-foreground">{formatCurrency(invoice.total_amount)}</span>
                </div>
                <div className="mx-auto w-full max-w-xl space-y-2">
                  <CustomerActions {...actionProps} autoApprove={shouldAutoApprove} layout="bar" />
                  {termsLine}
                </div>
              </div>
            )}

            <div className="max-lg:order-8">
              <DownloadPdfButton
                invoiceId={invoice.id}
                invoiceNumber={invoice.invoice_number}
                accessToken={token}
                status={invoice.workflow_status}
              />
            </div>

            <div id="payment" className={`scroll-mt-20 lg:scroll-mt-16 ${showPaymentFirst ? 'max-lg:order-2 lg:order-first' : 'max-lg:order-4'}`}>
              <PaymentCard
                invoiceId={invoice.id}
                totalAmount={invoice.total_amount}
                milestones={(milestones || []) as Milestone[]}
                workflowStatus={invoice.workflow_status}
                customerEmail={quote.email}
                accessToken={token}
                totalPaidFromTransactions={estimateData.totalPaid}
                payments={estimateData.payments}
              />
            </div>
          </aside>

          <div className="max-lg:contents lg:space-y-8 lg:pb-10 min-w-0">
            <section aria-labelledby="portal-menu" className="max-lg:order-3 min-w-0 scroll-mt-20 lg:scroll-mt-16">
              <h2 id="portal-menu" className={sectionTitle}>Your menu</h2>
              <p className="mt-1 text-sm text-muted-foreground text-pretty">
                {firstName ? `${firstName}, thank` : 'Thank'} you for inviting our family to cook for yours.
              </p>
              {dualEntree && (
                <p className="mt-4 border-l-2 border-gold pl-3 text-sm text-foreground">
                  <span className="font-medium">Dual entrée.</span> Both meats are served to every guest, two servings each.
                </p>
              )}
              <div className="mt-5 lg:mt-6">
                <EstimateLineItems
                  lineItems={lineItems}
                  subtotal={invoice.subtotal}
                  taxAmount={invoice.tax_amount || 0}
                  total={invoice.total_amount}
                />
              </div>
            </section>

            {catererNote && (
              <section aria-labelledby="portal-notes" className="max-lg:order-5 border-t border-border pt-6">
                <h2 id="portal-notes" className={sectionTitle}>A note from Soul Train's</h2>
                <p className="mt-3 border-l-2 border-gold pl-4 text-sm leading-relaxed text-foreground whitespace-pre-line">{catererNote}</p>
              </section>
            )}

            {/* The decision lives in one place (sidebar card, or the bottom bar below lg); only the approved state and change requests sit here */}
            {!isActionable && (
              <div className="max-lg:order-6 border-t border-border pt-6 empty:hidden">
                <CustomerActions {...actionProps} />
              </div>
            )}

          </div>
        </div>

        {/* Closing line for the whole page, centred under both columns */}
        <section aria-labelledby="portal-help" className="mt-8 border-t border-border py-8 text-center lg:mt-0 lg:py-10">
          <h2 id="portal-help" className={sectionTitle}>Questions? We're a call away.</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground text-pretty">
            Our family is glad to walk you through anything on this {docTitle.toLowerCase()}.
          </p>
          <p className="mt-3 flex flex-col items-center justify-center gap-x-6 sm:flex-row">
            <a href="tel:+18439700265" className={`${textLink} inline-flex min-h-11 items-center text-base font-medium text-foreground`}>(843) 970-0265</a>
            <a href="mailto:soultrainseatery@gmail.com" className={`${textLink} inline-flex min-h-11 items-center text-base font-medium text-foreground break-all`}>soultrainseatery@gmail.com</a>
          </p>
        </section>
      </div>

      <footer className={`portal-footer py-8 text-center ${isActionable ? 'max-lg:pb-48' : 'pb-[calc(2rem+env(safe-area-inset-bottom))]'}`}>
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-2 px-4 lg:px-8">
          <p className="font-script text-3xl font-bold leading-none">Soul Train's Eatery</p>
          <p className="text-sm">Family-run catering, proudly serving Charleston's Lowcountry.</p>
          <p className="flex flex-wrap items-center justify-center gap-x-6 text-sm">
            <button type="button" onClick={openTerms} className={`${footerLink}`}>Terms & Conditions</button>
            <a href="/privacy-policy" className={footerLink}>Privacy Policy</a>
          </p>
          <p className="text-xs opacity-90">© {new Date().getFullYear()} Soul Train's Eatery</p>
        </div>
      </footer>

      {/* The agreement is read in a pop-up, opened from the line beside Approve, the slim bar and the footer */}
      <Dialog open={termsOpen} onOpenChange={setTermsOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-elegant text-xl">Terms & Conditions</DialogTitle>
            <DialogDescription>The agreement that applies when you approve this {docTitle.toLowerCase()}.</DialogDescription>
          </DialogHeader>
          <StandardTermsAndConditions eventType={quote.compliance_level === 'government' ? 'government' : 'standard'} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
