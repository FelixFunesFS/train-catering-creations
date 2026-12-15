import { supabase } from '@/integrations/supabase/client';
import { VISITS_PAGE_SIZE, VISIT_COUNT_RULES, visitsRange, type VisitScope, type WebsiteVisit } from '@/lib/websiteVisits';
export { visitFacts, visitLabel, type WebsiteVisit } from '@/lib/websiteVisits';

export async function getWebsiteVisits(page: number, before: string, scope: VisitScope) {
  const { start } = visitsRange(page);
  const { data, error } = await supabase.rpc('get_website_visits', {
    p_before: before, p_offset: start, p_limit: VISITS_PAGE_SIZE + 1, p_counted_only: scope === 'real', ...VISIT_COUNT_RULES,
  });
  if (error) throw error;
  const rows = (data ?? []) as WebsiteVisit[];
  return { visits: rows.slice(0, VISITS_PAGE_SIZE), hasNext: rows.length > VISITS_PAGE_SIZE };
}

export interface VisitorAnalytics {
  visitors: number; page_views: number; previous_visitors: number; returning_visitors: number;
  menu_visitors: number; quote_form_visitors: number; inquiries: number;
  places: { city: string | null; region: string | null; visitors: number }[];
  sources: { source: string; visitors: number }[];
  devices: { device: string; visitors: number }[];
  daily: { day: string; visitors: number }[];
}

export async function getVisitorAnalytics(start: string, end: string) {
  const { data, error } = await supabase.rpc('get_visitor_analytics', { p_start: start, p_end: end, ...VISIT_COUNT_RULES });
  if (error) throw error;
  return data as unknown as VisitorAnalytics;
}
