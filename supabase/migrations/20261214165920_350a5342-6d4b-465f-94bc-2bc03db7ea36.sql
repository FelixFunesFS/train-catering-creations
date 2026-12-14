ALTER TABLE public.admin_notification_preferences
  ADD COLUMN IF NOT EXISTS visitor_surge_alerts boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS estimate_view_alerts boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION public.get_event_buzz(p_regions text[], p_bot_pattern text, p_hours integer)
RETURNS TABLE(quote_request_id uuid, nearby_visitors integer, all_visitors integer, places jsonb, window_open boolean)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  WITH ev AS (
    SELECT q.id, ((q.event_date + q.start_time) AT TIME ZONE 'America/New_York') AS starts
    FROM public.quote_requests q
    WHERE q.workflow_status IN ('approved','confirmed','in_progress','completed','awaiting_payment','paid')
      AND q.event_date <= current_date
      AND q.event_date > current_date - 180
  ),
  v AS (
    SELECT ev.id, a.session_id,
           max(a.metadata->'geo'->>'city') AS city,
           bool_or((a.metadata->'geo'->>'region') = ANY (p_regions)) AS nearby
    FROM ev
    JOIN public.analytics_events a
      ON a.event_type = 'page_visit'
     AND a.created_at >= ev.starts
     AND a.created_at < ev.starts + make_interval(hours => p_hours)
    WHERE ev.starts <= now()
      AND coalesce(a.metadata->>'is_automated', 'false') <> 'true'
      AND coalesce(a.user_agent, '') !~* p_bot_pattern
      AND coalesce(a.metadata->>'user_email', '') = ''
      AND coalesce(a.metadata->>'path', '') !~ '^/(estimate|approve|payment|admin|staff)'
    GROUP BY ev.id, a.session_id
  ),
  p AS (
    SELECT v.id, v.city, count(*)::int AS n,
           row_number() OVER (PARTITION BY v.id ORDER BY count(*) DESC, v.city) AS rn
    FROM v
    WHERE v.nearby AND v.city IS NOT NULL
    GROUP BY v.id, v.city
  )
  SELECT ev.id,
         (SELECT count(*)::int FROM v WHERE v.id = ev.id AND v.nearby),
         (SELECT count(*)::int FROM v WHERE v.id = ev.id),
         coalesce((SELECT jsonb_agg(jsonb_build_object('place', p.city, 'visitors', p.n) ORDER BY p.rn) FROM p WHERE p.id = ev.id AND p.rn <= 3), '[]'::jsonb),
         ev.starts + make_interval(hours => p_hours) > now()
  FROM ev
  WHERE ev.starts <= now();
$$;

REVOKE ALL ON FUNCTION public.get_event_buzz(text[], text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_event_buzz(text[], text, integer) TO authenticated, service_role;