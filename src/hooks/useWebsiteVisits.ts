import { useQuery } from '@tanstack/react-query';
import { getWebsiteVisits } from '@/services/WebsiteVisitsService';

export function useWebsiteVisits(page: number, before: string) {
  return useQuery({ queryKey: ['website-visits', before, page], queryFn: () => getWebsiteVisits(page, before), staleTime: 60000, refetchOnWindowFocus: false });
}