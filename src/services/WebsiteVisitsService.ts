import { supabase } from '@/integrations/supabase/client';
import { VISITS_PAGE_SIZE, visitsRange } from '@/lib/websiteVisits';
export { visitFacts, type WebsiteVisit } from '@/lib/websiteVisits';
export async function getWebsiteVisits(page: number, before: string) {
  const { start, end } = visitsRange(page);
  const cutoff = new Date(before);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 1);
  const { data, error } = await supabase.from('analytics_events')
    .select('id,created_at,metadata,user_agent')
    .eq('event_type', 'page_visit').gte('created_at', cutoff.toISOString()).lte('created_at', before)
    .order('created_at', { ascending: false }).order('id', { ascending: false })
    .range(start, end);
  if (error) throw error;
  return { visits: (data ?? []).slice(0, VISITS_PAGE_SIZE), hasNext: (data?.length ?? 0) > VISITS_PAGE_SIZE };
}