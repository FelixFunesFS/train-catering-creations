import { supabase } from '@/integrations/supabase/client';

/**
 * Starts the customer's estimate request as soon as the app boots on /estimate,
 * instead of after the page's own code has downloaded. Used once: the page takes
 * the answer on first load, and every later refresh asks again as before.
 */
// The query only goes out once it is awaited, so .then() is what actually sends it.
const load = (token: string) => supabase.rpc('get_estimate_with_line_items', { access_token: token }).then((result) => result);

let early: { token: string; request: ReturnType<typeof load> } | null = null;

export function startEstimatePrefetch(): void {
  if (typeof window === 'undefined' || window.location.pathname !== '/estimate') return;
  const token = new URLSearchParams(window.location.search).get('token');
  if (token) early = { token, request: load(token) };
}

/** The request for this token: the early one if it is still unused, otherwise a new one. */
export function loadEstimate(token: string): ReturnType<typeof load> {
  if (early?.token === token) {
    const { request } = early;
    early = null;
    return request;
  }
  return load(token);
}
