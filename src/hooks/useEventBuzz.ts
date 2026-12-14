import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import {
  AUTOMATED_AGENT_PATTERN, BUZZ_WINDOW_HOURS, NEARBY_REGIONS, type EventBuzz,
} from '../../supabase/functions/_shared/visitorAlerts';

/** Website visits in the two days after each booked event, keyed by event id. Admins only. */
export function useEventBuzz() {
  return useQuery({
    queryKey: ['event-buzz', BUZZ_WINDOW_HOURS],
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_event_buzz', {
        p_regions: NEARBY_REGIONS,
        p_bot_pattern: AUTOMATED_AGENT_PATTERN,
        p_hours: BUZZ_WINDOW_HOURS,
      });
      if (error) throw error;
      return new Map<string, EventBuzz>(
        (data || []).map((row) => [row.quote_request_id, {
          nearby_visitors: row.nearby_visitors,
          window_open: row.window_open,
          places: (row.places as EventBuzz['places']) || [],
        }]),
      );
    },
  });
}
