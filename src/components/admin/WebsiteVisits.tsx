import { useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useWebsiteVisits } from '@/hooks/useWebsiteVisits';
import { visitFacts, type WebsiteVisit } from '@/services/WebsiteVisitsService';

const time = (value: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(value));

export function WebsiteVisits() {
  const [page, setPage] = useState(0);
  const [before, setBefore] = useState(() => new Date().toISOString());
  const query = useWebsiteVisits(page, before);
  const visits = query.data?.visits ?? [];
  const label = (v: WebsiteVisit) => { const facts = visitFacts(v); return facts.excluded ? 'Not counted' : facts.returning ? 'Returning' : 'New visitor'; };
  return <section className="space-y-4">
    <div className="flex items-center justify-between gap-3">
      <h1 className="text-xl font-semibold">Website Visits</h1>
      <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => { setPage(0); setBefore(new Date().toISOString()); }}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
    </div>
    <p className="text-sm text-muted-foreground">Last 12 months · Times in Charleston · Locations are approximate. Private browsing may hide location or source.</p>
    {query.isError ? <div role="alert" className="border-y py-8"><p>Visits could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => query.refetch()}>Try again</Button></div>
      : query.isLoading ? <p role="status" className="border-y py-8 text-muted-foreground">Loading visits…</p>
      : visits.length === 0 ? <p className="border-y py-8 text-muted-foreground">No visits in this history yet.</p>
      : <>
        <div className="hidden lg:block"><table className="w-full table-fixed text-sm"><caption className="sr-only">Website visit history</caption><thead className="border-y text-left text-muted-foreground"><tr><th className="w-[22%] py-3 font-medium">Time</th><th className="w-[26%] font-medium">Location</th><th className="w-[20%] font-medium">Page</th><th className="w-[14%] font-medium">Device</th><th className="w-[18%] font-medium">Source</th></tr></thead><tbody>{visits.map(v => { const f = visitFacts(v); return <tr key={v.id} className="border-b align-top"><td className="py-3 pr-3 tabular-nums"><time dateTime={v.created_at}>{time(v.created_at)}</time><span className="mt-1 block text-xs text-muted-foreground">{label(v)}</span></td><td className="break-words py-3 pr-3">{f.location}</td><td className="break-words py-3 pr-3">{f.page}</td><td className="py-3 pr-3">{f.device}</td><td className="break-words py-3">{f.source}</td></tr>; })}</tbody></table></div>
        <ul className="grid gap-3 md:grid-cols-2 lg:hidden">{visits.map(v => { const f = visitFacts(v); return <li key={v.id} className="min-w-0 rounded-md border bg-card p-4"><div className="flex flex-wrap items-start justify-between gap-2"><time className="text-sm tabular-nums" dateTime={v.created_at}>{time(v.created_at)}</time><span className="text-xs text-muted-foreground">{label(v)}</span></div><p className="mt-2 break-words font-medium">{f.location}</p><dl className="mt-3 grid grid-cols-[4rem_minmax(0,1fr)] gap-x-2 gap-y-1 text-sm"><dt className="text-muted-foreground">Page</dt><dd className="break-words">{f.page}</dd><dt className="text-muted-foreground">Device</dt><dd>{f.device}</dd><dt className="text-muted-foreground">Source</dt><dd className="break-words">{f.source}</dd></dl></li>; })}</ul>
      </>}
    <nav aria-label="Visit history pages" className="flex items-center justify-between gap-2 border-t pt-4">
      <Button variant="outline" size="sm" disabled={page === 0 || query.isFetching} onClick={() => setPage(p => p - 1)}><ChevronLeft className="mr-1 h-4 w-4" />Previous</Button>
      <span aria-live="polite" className="text-sm tabular-nums">Page {page + 1}</span>
      <Button variant="outline" size="sm" disabled={!query.data?.hasNext || query.isFetching || query.isError} onClick={() => setPage(p => p + 1)}>Next<ChevronRight className="ml-1 h-4 w-4" /></Button>
    </nav>
  </section>;
}