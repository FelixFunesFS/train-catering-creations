import { useQuery } from '@tanstack/react-query';
import { getVisitorAnalytics, getWebsiteVisits } from '@/services/WebsiteVisitsService';
import type { VisitScope } from '@/lib/websiteVisits';

export function useWebsiteVisits(page: number, before: string, scope: VisitScope) {
  return useQuery({ queryKey: ['website-visits', scope, before, page], queryFn: () => getWebsiteVisits(page, before, scope), staleTime: 60000, refetchOnWindowFocus: false });
}

export function useVisitorAnalytics(start: string, end: string) {
  return useQuery({ queryKey: ['visitor-analytics', start, end], queryFn: () => getVisitorAnalytics(start, end), staleTime: 300000, refetchOnWindowFocus: false });
}
