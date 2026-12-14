/**
 * Event and contact facts inside the navy heading of the customer's estimate page, each fact once: stacked on
 * phones, two-up on tablets, one row of four from lg. An icon stands for each label (the label stays for screen readers).
 */
import { CalendarDays, Leaf, MapPin, Phone, Users, type LucideIcon } from 'lucide-react';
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

const link = 'rounded-sm underline decoration-navy-foreground/40 underline-offset-4 hover:decoration-navy-foreground break-words focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2';

function Fact({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: React.ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[1rem_minmax(0,1fr)] gap-x-2.5">
      <dt className="pt-0.5">
        <Icon className="h-4 w-4 text-gold" aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </dt>
      <dd className="min-w-0 text-sm leading-snug text-navy-foreground">{children}</dd>
    </div>
  );
}

export function EventOverview({ quote, className = '' }: EventOverviewProps) {
  const phoneLink = formatPhoneLink(quote.phone);
  const emailLink = formatEmailLink(quote.email);
  const locationLink = formatLocationLink(quote.location);
  const services = [
    quote.wait_staff_requested && 'Wait staff',
    quote.bussing_tables_needed && 'Bussing tables',
    quote.cocktail_hour && 'Cocktail hour',
  ].filter(Boolean) as string[];

  const muted = 'block text-navy-foreground/70';

  return (
    <dl aria-label="Event details" className={`grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-4 ${className}`}>
      <Fact icon={CalendarDays} label="When">
        <span className="font-medium">{formatDate(quote.event_date)}</span>
        {quote.start_time && <span className={muted}>Starts {formatTime(quote.start_time)}</span>}
        {quote.serving_start_time && quote.serving_start_time !== quote.start_time && (
          <span className={muted}>Serving begins {formatTime(quote.serving_start_time)}</span>
        )}
      </Fact>
      <Fact icon={Users} label="Guests and service">
        <span className="font-medium">{quote.guest_count} guests</span>
        <span className={muted}>{[formatServiceType(quote.service_type), ...services].join(' · ')}</span>
        {quote.guest_count_with_restrictions && (
          <span className="flex items-center gap-1.5 text-navy-foreground/70">
            <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
            {quote.guest_count_with_restrictions} vegetarian portions
          </span>
        )}
      </Fact>
      <Fact icon={MapPin} label="Where">
        {quote.location ? (
          locationLink ? (
            <a href={locationLink} target="_blank" rel="noopener noreferrer" className={`${link} font-medium`}>{quote.location}</a>
          ) : <span className="font-medium">{quote.location}</span>
        ) : <span className="text-navy-foreground/70">Location to be confirmed</span>}
        {isMilitaryEvent(quote.event_type) && quote.military_organization && (
          <span className={muted}>{quote.military_organization}</span>
        )}
      </Fact>
      <Fact icon={Phone} label="Contact on file">
        <span className="block">
          {phoneLink ? <a href={phoneLink} className={`${link} font-medium`}>{quote.phone}</a> : <span className="font-medium">{quote.phone}</span>}
        </span>
        <span className="block truncate text-navy-foreground/70" title={quote.email}>
          {emailLink ? <a href={emailLink} className={link}>{quote.email}</a> : quote.email}
        </span>
      </Fact>
    </dl>
  );
}
