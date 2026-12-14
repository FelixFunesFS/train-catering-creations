/**
 * Event and contact facts on the customer's estimate page, each fact once: stacked on phones, two-up on
 * tablets, one full-width row of four from lg.
 */
import { Leaf } from 'lucide-react';
import { formatDate, formatTime, formatServiceType } from '@/utils/formatters';
import { formatPhoneLink, formatEmailLink, formatLocationLink } from '@/utils/linkFormatters';
import { isMilitaryEvent } from '@/utils/eventTypeUtils';

interface EventOverviewProps {
  quote: {
    contact_name: string;
    email: string;
    phone: string;
    event_date: string;
    start_time?: string | null;
    serving_start_time?: string | null;
    guest_count: number;
    service_type: string;
    location?: string | null;
    event_type: string;
    military_organization?: string | null;
    guest_count_with_restrictions?: string | null;
    wait_staff_requested?: boolean;
    bussing_tables_needed?: boolean;
    cocktail_hour?: boolean;
    special_requests?: string | null;
  };
  className?: string;
  titleClassName?: string;
}

const link = 'rounded-sm underline decoration-border underline-offset-4 hover:decoration-foreground break-words focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

// Small label above its value; the first line of each fact is the one the customer checks before approving.
function Fact({ label, className = '', children }: { label: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-sm leading-relaxed text-foreground">{children}</dd>
    </div>
  );
}

export function EventOverview({ quote, className, titleClassName = '' }: EventOverviewProps) {
  const phoneLink = formatPhoneLink(quote.phone);
  const emailLink = formatEmailLink(quote.email);
  const locationLink = formatLocationLink(quote.location);
  const services = [
    quote.wait_staff_requested && 'Wait staff',
    quote.bussing_tables_needed && 'Bussing tables',
    quote.cocktail_hour && 'Cocktail hour',
  ].filter(Boolean) as string[];

  const muted = 'block text-muted-foreground';

  return (
    <section aria-labelledby="event-overview" className={className}>
      <h2 id="event-overview" className={`mb-3 lg:sr-only ${titleClassName}`}>Your event</h2>
      <dl className="grid gap-x-8 gap-y-4 rounded-lg border border-border bg-card px-4 py-4 sm:grid-cols-2 lg:grid-cols-4 lg:px-6 lg:py-5">
        <Fact label="When">
          <span className="font-medium">{formatDate(quote.event_date)}</span>
          {quote.start_time && <span className={muted}>Starts {formatTime(quote.start_time)}</span>}
          {quote.serving_start_time && quote.serving_start_time !== quote.start_time && (
            <span className={muted}>Serving begins {formatTime(quote.serving_start_time)}</span>
          )}
        </Fact>
        <Fact label="Guests and service">
          <span className="font-medium">{quote.guest_count} guests</span>
          <span className={muted}>{formatServiceType(quote.service_type)}</span>
          {services.length > 0 && <span className={muted}>{services.join(' · ')}</span>}
          {quote.guest_count_with_restrictions && (
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <Leaf className="h-3.5 w-3.5 text-success" aria-hidden="true" />
              {quote.guest_count_with_restrictions} vegetarian portions
            </span>
          )}
        </Fact>
        <Fact label="Where">
          {quote.location ? (
            locationLink ? (
              <a href={locationLink} target="_blank" rel="noopener noreferrer" className={`${link} font-medium`}>{quote.location}</a>
            ) : <span className="font-medium">{quote.location}</span>
          ) : <span className="text-muted-foreground">To be confirmed</span>}
          {isMilitaryEvent(quote.event_type) && quote.military_organization && (
            <span className={muted}>{quote.military_organization}</span>
          )}
        </Fact>
        <Fact label="Contact">
          <span className="font-medium">{quote.contact_name}</span>
          <span className="block truncate">
            {emailLink ? <a href={emailLink} className={link}>{quote.email}</a> : quote.email}
          </span>
          <span className="block">
            {phoneLink ? <a href={phoneLink} className={link}>{quote.phone}</a> : quote.phone}
          </span>
        </Fact>
        {quote.special_requests && (
          <Fact label="Your requests" className="border-t border-border/60 pt-4 sm:col-span-2 lg:col-span-4">
            <span className="block max-w-prose whitespace-pre-line">{quote.special_requests}</span>
          </Fact>
        )}
      </dl>
    </section>
  );
}
