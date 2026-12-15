CREATE OR REPLACE FUNCTION public.is_counted_website_visit(
  p_metadata jsonb, p_user_agent text, p_bot_pattern text, p_path_pattern text, p_referrer_pattern text
) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(p_metadata->>'is_automated', 'false') <> 'true'
    AND coalesce(p_metadata->'geo'->>'hosting', 'false') <> 'true'
    AND p_user_agent IS NOT NULL AND p_user_agent !~* p_bot_pattern
    AND coalesce(p_metadata->>'user_email', '') = ''
    AND coalesce(p_metadata->>'is_pwa', 'false') <> 'true'
    AND coalesce(p_metadata->>'path', '/') !~* p_path_pattern
    AND coalesce(p_metadata->>'referrer_source', '') !~* p_referrer_pattern
$$;

CREATE OR REPLACE FUNCTION public.get_website_visits(
  p_before timestamptz, p_offset integer, p_limit integer, p_counted_only boolean,
  p_bot_pattern text, p_path_pattern text, p_referrer_pattern text
) RETURNS TABLE(id uuid, created_at timestamptz, metadata jsonb, user_agent text, counted boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT * FROM (
    SELECT e.id, e.created_at, e.metadata, e.user_agent,
      public.is_counted_website_visit(e.metadata, e.user_agent, p_bot_pattern, p_path_pattern, p_referrer_pattern) AS counted
    FROM public.analytics_events e
    WHERE e.event_type = 'page_visit' AND e.created_at <= p_before AND e.created_at >= p_before - interval '12 months'
  ) v
  WHERE NOT p_counted_only OR v.counted
  ORDER BY v.created_at DESC, v.id DESC
  OFFSET greatest(p_offset, 0) LIMIT least(greatest(p_limit, 1), 101)
$$;

CREATE OR REPLACE FUNCTION public.get_visitor_analytics(
  p_start timestamptz, p_end timestamptz, p_bot_pattern text, p_path_pattern text, p_referrer_pattern text
) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH counted AS (
    SELECT coalesce(e.session_id, e.id::text) AS visitor, e.created_at, e.metadata
    FROM public.analytics_events e
    WHERE e.event_type = 'page_visit'
      AND e.created_at >= p_start - (p_end - p_start) AND e.created_at < p_end
      AND public.is_counted_website_visit(e.metadata, e.user_agent, p_bot_pattern, p_path_pattern, p_referrer_pattern)
  ),
  cur AS (SELECT * FROM counted WHERE created_at >= p_start),
  firsts AS (SELECT DISTINCT ON (visitor) visitor, metadata FROM cur ORDER BY visitor, created_at)
  SELECT jsonb_build_object(
    'visitors', (SELECT count(DISTINCT visitor) FROM cur),
    'page_views', (SELECT count(*) FROM cur),
    'previous_visitors', (SELECT count(DISTINCT visitor) FROM counted WHERE created_at < p_start),
    'returning_visitors', (SELECT count(DISTINCT visitor) FROM cur WHERE metadata->>'is_returning' = 'true'),
    'menu_visitors', (SELECT count(DISTINCT visitor) FROM cur WHERE metadata->>'path' LIKE '/menu%'),
    'quote_form_visitors', (SELECT count(DISTINCT visitor) FROM cur WHERE metadata->>'path' LIKE '/request-quote%'),
    'inquiries', (SELECT count(*) FROM public.quote_requests q WHERE q.created_at >= p_start AND q.created_at < p_end),
    'places', coalesce((SELECT jsonb_agg(jsonb_build_object('city', city, 'region', region, 'visitors', n) ORDER BY n DESC, city) FROM (
      SELECT metadata->'geo'->>'city' AS city, metadata->'geo'->>'region' AS region, count(*) AS n
      FROM firsts GROUP BY 1, 2 ORDER BY n DESC LIMIT 8) p), '[]'::jsonb),
    'sources', coalesce((SELECT jsonb_agg(jsonb_build_object('source', source, 'visitors', n) ORDER BY n DESC) FROM (
      SELECT coalesce(nullif(metadata->>'referrer_source', ''), 'Direct') AS source, count(*) AS n
      FROM firsts GROUP BY 1 ORDER BY n DESC LIMIT 12) s), '[]'::jsonb),
    'devices', coalesce((SELECT jsonb_agg(jsonb_build_object('device', device, 'visitors', n) ORDER BY n DESC) FROM (
      SELECT coalesce(nullif(metadata->>'device_type', ''), 'Unknown') AS device, count(*) AS n
      FROM firsts GROUP BY 1) d), '[]'::jsonb),
    'daily', coalesce((SELECT jsonb_agg(jsonb_build_object('day', day, 'visitors', n) ORDER BY day) FROM (
      SELECT (created_at AT TIME ZONE 'America/New_York')::date AS day, count(DISTINCT visitor) AS n
      FROM cur GROUP BY 1) t), '[]'::jsonb)
  )
$$;

REVOKE ALL ON FUNCTION public.get_website_visits(timestamptz, integer, integer, boolean, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_visitor_analytics(timestamptz, timestamptz, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_website_visits(timestamptz, integer, integer, boolean, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_visitor_analytics(timestamptz, timestamptz, text, text, text) TO authenticated;