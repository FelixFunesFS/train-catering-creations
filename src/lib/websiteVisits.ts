import type { Json } from '@/integrations/supabase/types';
import { AUTOMATED_AGENT_PATTERN, EDITOR_REFERRER_PATTERN, NOT_COUNTED_PATH_PATTERN } from '../../supabase/functions/_shared/visitorAlerts';

export const VISITS_PAGE_SIZE = 25;
/** The rules the database applies to decide whether a visit counts; passed to the visit RPCs so they never drift from the alerts. */
export const VISIT_COUNT_RULES = { p_bot_pattern: AUTOMATED_AGENT_PATTERN, p_path_pattern: NOT_COUNTED_PATH_PATTERN, p_referrer_pattern: EDITOR_REFERRER_PATTERN };
export type VisitScope = 'real' | 'all';
export interface WebsiteVisit { id: string; created_at: string; metadata: Json; user_agent: string | null; counted: boolean }

export function visitsRange(page: number) {
  const start = Math.max(0, Math.floor(Number.isFinite(page) ? page : 0)) * VISITS_PAGE_SIZE;
  return { start, end: start + VISITS_PAGE_SIZE };
}

const OWN_SITE = /(^|\.)soultrainseatery\.com$|train-catering-creations\.lovable\.app$/i;
const SEARCH = /^(google|bing|yahoo|duckduckgo(\.com)?)$/i;
/** Plain-language source: own-site and unknown referrers read as direct or word of mouth. */
export function sourceLabel(raw: string | null | undefined): string {
  const s = (raw ?? '').trim().replace(/^www\./i, '');
  if (!s || /^direct$/i.test(s) || OWN_SITE.test(s)) return 'Direct / word of mouth';
  if (SEARCH.test(s)) return s.replace(/\.com$/i, '').replace(/^./, c => c.toUpperCase());
  if (/checkout\.stripe\.com/i.test(s)) return 'Stripe checkout';
  return s;
}

export function visitFacts(visit: WebsiteVisit) {
  const m = visit.metadata && typeof visit.metadata === 'object' && !Array.isArray(visit.metadata) ? visit.metadata : {};
  const text = (key: string, fallback: string) => typeof m[key] === 'string' && m[key] ? String(m[key]) : fallback;
  const raw = text('referrer_source', '');
  return {
    page: text('page_name', 'Website'), location: text('location', 'Location unavailable').replace(/^Unknown location$/, 'Location unavailable'),
    device: text('device_type', 'Unknown device'), source: raw ? sourceLabel(raw) : 'Direct / not shared',
    returning: m.is_returning === true,
  };
}

export function visitLabel(visit: WebsiteVisit) {
  return !visit.counted ? 'Not counted' : visitFacts(visit).returning ? 'Returning' : 'New visitor';
}

/** Whole-percent change against the previous period; null when there is nothing to compare with. */
export function percentChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return Math.round(((current - previous) / previous) * 100);
}

/** Inquiries per 100 real visitors, one decimal. */
export function inquiryRate(inquiries: number, visitors: number): number | null {
  if (!visitors) return null;
  return Math.round((inquiries / visitors) * 1000) / 10;
}

/** Merges sources that read the same once labelled (e.g. Direct and the site's own domain). */
export function groupSources(rows: { source: string; visitors: number }[]) {
  const map = new Map<string, number>();
  for (const r of rows) map.set(sourceLabel(r.source), (map.get(sourceLabel(r.source)) ?? 0) + r.visitors);
  return [...map].map(([source, visitors]) => ({ source, visitors })).sort((a, b) => b.visitors - a.visitors);
}
