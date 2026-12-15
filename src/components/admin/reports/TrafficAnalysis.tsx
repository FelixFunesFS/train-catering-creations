import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { endOfDay, startOfDay } from 'date-fns';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useVisitorAnalytics } from '@/hooks/useWebsiteVisits';
import { groupSources, inquiryRate, percentChange } from '@/lib/websiteVisits';
import { NEARBY_REGIONS } from '../../../../supabase/functions/_shared/visitorAlerts';

const num = new Intl.NumberFormat('en-US');
const shortDay = (d: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));

function Kpi({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="min-w-0 rounded-md border bg-card p-4">
    <p className="text-sm text-muted-foreground">{label}</p>
    <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
    {note && <p className="mt-1 text-xs text-muted-foreground">{note}</p>}
  </div>;
}

function RankedList({ rows, total, empty }: { rows: { label: string; value: number }[]; total: number; empty: string }) {
  if (!rows.length) return <p className="py-6 text-sm text-muted-foreground">{empty}</p>;
  return <ul className="space-y-3">{rows.map(r => {
    const pct = total ? Math.round((r.value / total) * 100) : 0;
    return <li key={r.label} className="text-sm">
      <div className="flex items-baseline justify-between gap-3"><span className="min-w-0 break-words">{r.label}</span><span className="shrink-0 tabular-nums text-muted-foreground">{num.format(r.value)} · {pct}%</span></div>
      <div className="mt-1 h-1.5 rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-foreground/70" style={{ width: `${pct}%` }} /></div>
    </li>;
  })}</ul>;
}

export function TrafficAnalysis({ startDate, endDate }: { startDate: Date; endDate: Date }) {
  const start = startOfDay(startDate).toISOString();
  const end = endOfDay(endDate).toISOString();
  const query = useVisitorAnalytics(start, end);
  const d = query.data;

  const places = useMemo(() => (d?.places ?? []).map(p => ({ label: [p.city, p.region].filter(Boolean).join(', ') || 'Location unavailable', value: p.visitors })), [d]);
  const sources = useMemo(() => groupSources(d?.sources ?? []).slice(0, 8).map(s => ({ label: s.source, value: s.visitors })), [d]);
  const devices = useMemo(() => (d?.devices ?? []).map(x => ({ label: x.device, value: x.visitors })), [d]);

  if (query.isLoading) return <div className="space-y-4"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[1, 2, 3, 4].map(i => <Skeleton key={i} className="h-24" />)}</div><Skeleton className="h-72" /></div>;
  if (query.isError || !d) return <div role="alert" className="border-y py-8"><p>Website traffic could not be loaded.</p><Button variant="outline" className="mt-3" onClick={() => query.refetch()}>Try again</Button></div>;

  const change = percentChange(d.visitors, d.previous_visitors);
  const rate = inquiryRate(d.inquiries, d.visitors);

  return <div className="space-y-4">
    <p className="text-sm text-muted-foreground">Real visitors only: automated traffic, your team, the installed app, customers opening their estimate and editor previews are left out. The event and service filters do not apply here.</p>
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Kpi label="Real visitors" value={num.format(d.visitors)} note={change === null ? 'No earlier period to compare' : `${change > 0 ? '+' : ''}${change}% vs previous period`} />
      <Kpi label="Returning visitors" value={num.format(d.returning_visitors)} note={d.visitors ? `${Math.round((d.returning_visitors / d.visitors) * 100)}% of visitors` : undefined} />
      <Kpi label="Looked at the menu" value={num.format(d.menu_visitors)} note={`${num.format(d.quote_form_visitors)} opened the quote form`} />
      <Kpi label="Inquiries received" value={num.format(d.inquiries)} note={rate === null ? undefined : `${rate} per 100 visitors`} />
    </div>

    <Card>
      <CardHeader className="pb-2"><CardTitle className="text-base">Visitors per day</CardTitle></CardHeader>
      <CardContent>
        {d.daily.length === 0 ? <p className="py-6 text-sm text-muted-foreground">No real visitors in this period.</p> :
          <div className="h-56"><ResponsiveContainer width="100%" height="100%">
            <BarChart data={d.daily} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <CartesianGrid vertical={false} className="stroke-muted" />
              <XAxis dataKey="day" tickFormatter={shortDay} tick={{ fontSize: 11 }} minTickGap={16} />
              <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip labelFormatter={(v: string) => shortDay(v)} formatter={(v: number) => [num.format(v), 'Visitors']} />
              <Bar dataKey="visitors" fill="hsl(var(--foreground))" fillOpacity={0.7} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer></div>}
      </CardContent>
    </Card>

    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      <Card><CardHeader className="pb-2"><CardTitle className="text-base">Where visitors are</CardTitle></CardHeader>
        <CardContent><RankedList rows={places} total={d.visitors} empty="No locations yet." />
          {places.length > 0 && <p className="mt-3 text-xs text-muted-foreground">Phones near Charleston can show a city elsewhere in {NEARBY_REGIONS.join(', ')}.</p>}</CardContent></Card>
      <Card><CardHeader className="pb-2"><CardTitle className="text-base">How they found you</CardTitle></CardHeader>
        <CardContent><RankedList rows={sources} total={d.visitors} empty="No sources yet." /></CardContent></Card>
      <Card className="md:col-span-2 xl:col-span-1"><CardHeader className="pb-2"><CardTitle className="text-base">Devices</CardTitle></CardHeader>
        <CardContent><RankedList rows={devices} total={d.visitors} empty="No devices yet." />
          <Button asChild variant="outline" size="sm" className="mt-4"><Link to="/admin?view=visits">See each visit</Link></Button></CardContent></Card>
    </div>
  </div>;
}
