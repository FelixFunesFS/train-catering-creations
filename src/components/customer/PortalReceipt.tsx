import type { ReactNode } from 'react';

interface PortalReceiptProps {
  eyebrow?: string;
  title: string;
  lead?: ReactNode;
  children?: ReactNode;
}

/** Shared page frame for the customer's payment result pages: the same navy heading and quiet footer as the estimate page. */
export function PortalReceipt({ eyebrow, title, lead, children }: PortalReceiptProps) {
  return (
    <div className="min-h-screen bg-background flex flex-col">
      <header className="portal-heading bg-navy-dark text-navy-foreground">
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-6 py-8 sm:py-10">
          <p className="text-[11px] sm:text-xs font-medium uppercase tracking-[0.2em] text-gold">
            Soul Train's Eatery <span aria-hidden="true">·</span> Charleston's Lowcountry
          </p>
          {eyebrow && <p className="mt-4 text-sm text-navy-foreground/70">{eyebrow}</p>}
          <h1 className={`${eyebrow ? 'mt-1' : 'mt-4'} font-elegant text-3xl sm:text-4xl leading-tight text-balance`}>{title}</h1>
          <div className="mt-6 h-px w-16 bg-gold" aria-hidden="true" />
          {lead && <p className="mt-4 max-w-xl text-sm sm:text-base text-navy-foreground/85 text-pretty">{lead}</p>}
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-2xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">{children}</main>

      <footer className="border-t border-border">
        <div className="mx-auto w-full max-w-2xl px-4 sm:px-6 py-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-sm text-muted-foreground">
          <p>
            Questions? Our family is happy to help. Call{' '}
            <a href="tel:+18439700265" className="text-foreground underline underline-offset-4 whitespace-nowrap">(843) 970-0265</a>{' '}
            or email{' '}
            <a href="mailto:soultrainseatery@gmail.com" className="text-foreground underline underline-offset-4 break-all sm:whitespace-nowrap">soultrainseatery@gmail.com</a>.
          </p>
        </div>
      </footer>
    </div>
  );
}

export const receiptSectionTitle = 'font-elegant text-xl sm:text-2xl text-foreground';
