CREATE INDEX IF NOT EXISTS analytics_page_visit_history_idx ON public.analytics_events (created_at DESC, id DESC) WHERE event_type = 'page_visit';
GRANT SELECT ON public.analytics_events TO authenticated;
GRANT ALL ON public.analytics_events TO service_role;
SELECT cron.schedule('prune-website-visits-monthly', '20 4 1 * *', $$DELETE FROM public.analytics_events WHERE event_type = 'page_visit' AND created_at < now() - interval '12 months'$$);