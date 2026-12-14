/**
 * Event and contact facts on the customer's estimate page: one quiet panel, each fact once.
 */
import { Calendar, MapPin, Users, User, Mail, Phone, Leaf, Shield, ConciergeBell, NotebookPen } from 'lucide-react';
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
  /** Beside-the-menu layout: facts sit two across from lg. */
  wide?: boolean;
  className?: string;
}

const link = 'underline decoration-border underline-offset-4 hover:decoration-foreground break-words';

function Row({ icon: Icon, label, children, className = '' }: { icon: typeof Calendar; label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`flex gap-3 py-3 ${className}`}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <dt className="text-xs uppercase tracking-wide text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 text-sm text-foreground">{children}</dd>
      </div>
    </div>
  );
}

export function EventOverview({ quote, wide, className }: EventOverviewProps) {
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
      <div className="rounded-lg border border-border bg-card px-4 sm:px-5">
        <h2 id="event-overview" className="pt-4 font-elegant text-lg text-foreground">Your event</h2>
        <dl className={`divide-y divide-border/60 ${wide ? 'lg:grid lg:grid-cols-2 lg:gap-x-8 lg:divide-y-0 lg:pb-2' : ''}`}>
          <Row icon={Calendar} label="When">
            <span className="font-medium">{formatDate(quote.event_date)}</span>
            {quote.start_time && ` at ${formatTime(quote.start_time)}`}
            {quote.serving_start_time && quote.serving_start_time !== quote.start_time && (
              <span className="block text-muted-foreground">Serving begins {formatTime(quote.serving_start_time)}</span>
            )}
          </Row>
          <Row icon={Users} label="Guests and service">
            <span className="font-medium">{quote.guest_count} guests</span>
            <span className="block text-muted-foreground">{formatServiceType(quote.service_type)}</span>
            {quote.guest_count_with_restrictions && (
              <span className="mt-1 flex items-center gap-1.5 text-muted-foreground">
                <Leaf className="h-3.5 w-3.5 text-success" aria-hidden="true" />
                {quote.guest_count_with_restrictions} vegetarian portions
              </span>
            )}
          </Row>
          {quote.location && (
            <Row icon={MapPin} label="Where">
              {locationLink ? (
                <a href={locationLink} target="_blank" rel="noopener noreferrer" className={link}>{quote.location}</a>
              ) : quote.location}
            </Row>
          )}
          {isMilitaryEvent(quote.event_type) && quote.military_organization && (
            <Row icon={Shield} label="Military organization">{quote.military_organization}</Row>
          )}
          {services.length > 0 && <Row icon={ConciergeBell} label="Added services">{services.join(' · ')}</Row>}
          {quote.special_requests && (
            <Row icon={NotebookPen} label="Special requests" className={wide ? 'lg:col-span-2' : ''}>
              <span className="whitespace-pre-line">{quote.special_requests}</span>
            </Row>
          )}
          <Row icon={User} label="Primary contact">
            <span className="font-medium">{quote.contact_name}</span>
            <span className="mt-1 flex items-center gap-1.5 min-w-0">
              <Mail className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              {emailLink ? <a href={emailLink} className={`${link} truncate`}>{quote.email}</a> : <span className="truncate">{quote.email}</span>}
            </span>
            <span className="mt-1 flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              {phoneLink ? <a href={phoneLink} className={link}>{quote.phone}</a> : quote.phone}
            </span>
          </Row>
        </dl>
      </div>
    </section>
  );
}
