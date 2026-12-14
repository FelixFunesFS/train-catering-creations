/**
 * Event and contact facts on the customer's estimate page: one quiet panel, each fact once.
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
}

const link = 'rounded-sm underline decoration-border underline-offset-4 hover:decoration-foreground break-words focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

// Label beside value, with room to breathe: these are the facts the customer checks before approving.
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-x-4 py-2.5">
      <dt className="pt-0.5 text-[11px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm leading-relaxed text-foreground">{children}</dd>
    </div>
  );
}

export function EventOverview({ quote, className }: EventOverviewProps) {
  const phoneLink = formatPhoneLink(quote.phone);
  const emailLink = formatEmailLink(quote.email);
  const locationLink = formatLocationLink(quote.location);
  const services = [
    quote.wait_staff_requested && 'Wait staff',
    quote.bussing_tables_needed && 'Bussing tables',
    quote.cocktail_hour && 'Cocktail hour',
  ].filter(Boolean) as string[];

  return (
    <section aria-labelledby="event-overview" className={className}>
      <div className="rounded-lg border border-border bg-card px-4 pb-1.5 lg:px-5">
        <h2 id="event-overview" className="pt-4 pb-1.5 font-elegant text-lg text-foreground">Your event</h2>
        <dl className="divide-y divide-border/60">
          <Row label="When">
            <span className="font-medium">{formatDate(quote.event_date)}</span>
            {quote.start_time && ` at ${formatTime(quote.start_time)}`}
            {quote.serving_start_time && quote.serving_start_time !== quote.start_time && (
              <span className="block text-muted-foreground">Serving begins {formatTime(quote.serving_start_time)}</span>
            )}
          </Row>
          <Row label="Guests">
            <span className="font-medium">{quote.guest_count} guests</span>
            <span className="text-muted-foreground"> · {formatServiceType(quote.service_type)}</span>
            {quote.guest_count_with_restrictions && (
              <span className="mt-0.5 flex items-center gap-1.5 text-muted-foreground">
                <Leaf className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                {quote.guest_count_with_restrictions} vegetarian portions
              </span>
            )}
          </Row>
          {quote.location && (
            <Row label="Where">
              {locationLink ? (
                <a href={locationLink} target="_blank" rel="noopener noreferrer" className={link}>{quote.location}</a>
              ) : quote.location}
            </Row>
          )}
          {isMilitaryEvent(quote.event_type) && quote.military_organization && (
            <Row label="Unit">{quote.military_organization}</Row>
          )}
          {services.length > 0 && <Row label="Services">{services.join(' · ')}</Row>}
          {quote.special_requests && (
            <Row label="Requests">
              <span className="whitespace-pre-line">{quote.special_requests}</span>
            </Row>
          )}
          <Row label="Contact">
            <span className="font-medium">{quote.contact_name}</span>
            <span className="block truncate">
              {emailLink ? <a href={emailLink} className={link}>{quote.email}</a> : quote.email}
            </span>
            <span className="block">
              {phoneLink ? <a href={phoneLink} className={link}>{quote.phone}</a> : quote.phone}
            </span>
          </Row>
        </dl>
      </div>
    </section>
  );
}
