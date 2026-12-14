import type { Json } from '@/integrations/supabase/types';
import { isAutomatedVisit, isCustomerOrTeamPath } from '../../supabase/functions/_shared/visitorAlerts';

export const VISITS_PAGE_SIZE = 25;
export interface WebsiteVisit { id: string; created_at: string; metadata: Json; user_agent: string | null }
export function visitsRange(page: number) {
  const start = Math.max(0, Math.floor(Number.isFinite(page) ? page : 0)) * VISITS_PAGE_SIZE;
  return { start, end: start + VISITS_PAGE_SIZE };
}
export function visitFacts(visit: WebsiteVisit) {
  const m = visit.metadata && typeof visit.metadata === 'object' && !Array.isArray(visit.metadata) ? visit.metadata : {};
  const text = (key: string, fallback: string) => typeof m[key] === 'string' && m[key] ? String(m[key]) : fallback;
  return {
    page: text('page_name', 'Website'), location: text('location', 'Location unavailable').replace(/^Unknown location$/, 'Location unavailable'),
    device: text('device_type', 'Unknown device'), source: text('referrer_source', 'Direct / not shared'),
    returning: m.is_returning === true,
    excluded: m.is_automated === true || isAutomatedVisit(visit.user_agent) || !!m.user_email || isCustomerOrTeamPath(text('path', '/')),
  };
}