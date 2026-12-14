import { supabase } from '@/integrations/supabase/client';

/** Fire-and-forget: close any open Stripe payment pages for this invoice after a price change. */
export function expireStaleCheckouts(invoiceId: string | null | undefined): void {
  if (!invoiceId) return;
  supabase.functions
    .invoke('expire-stale-checkout-sessions', { body: { invoice_id: invoiceId } })
    .catch((err) => console.warn('Could not close open payment pages', err));
}

let lastSweep = 0;

/**
 * Tidy payments that were started but never finished, at most once every 10 minutes.
 * Stripe decides each one; resolves to how many rows changed (0 on any failure).
 */
export async function sweepUnfinishedCheckouts(): Promise<number> {
  if (Date.now() - lastSweep < 10 * 60_000) return 0;
  lastSweep = Date.now();
  try {
    const { data, error } = await supabase.functions.invoke('expire-stale-checkout-sessions', { body: { sweep: true } });
    if (error) return 0;
    return (data?.closed ?? 0) + (data?.declined ?? 0);
  } catch {
    return 0;
  }
}
