export interface VisitGeo {
  city?: string;
  region?: string;
  country?: string;
  lat?: number;
  lon?: number;
  hosting?: boolean;
}

export function geoFromHeaders(headers: Headers): VisitGeo {
  const clean = (key: string) => {
    const value = headers.get(key)?.trim();
    return value && value !== 'XX' && value !== 'T1' ? value.slice(0, 100) : undefined;
  };
  return { city: clean('cf-ipcity'), region: clean('cf-region'), country: clean('cf-ipcountry') };
}

export function isPublicIP(ip: string): boolean {
  if (ip.includes(':')) return /^[0-9a-f:]+$/i.test(ip) && !/^(::|fc|fd|fe80)/i.test(ip);
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some(p => !Number.isInteger(p) || p < 0 || p > 255)) return false;
  const [a, b] = parts;
  return a !== 0 && a !== 10 && a !== 127 && a < 224 && !(a === 192 && b === 168) && !(a === 172 && b >= 16 && b <= 31) && !(a === 169 && b === 254) && !(a === 100 && b >= 64 && b <= 127);
}

/** Bounded per-isolate cache and circuit breaker; not a global provider quota guarantee. */
export function createGeoResolver(fetcher: typeof fetch = fetch, now = Date.now) {
  const cache = new Map<string, { value: VisitGeo; expires: number }>();
  const pending = new Map<string, Promise<VisitGeo>>();
  let windowStart = 0, requests = 0, blockedUntil = 0;
  return async (ip: string, headers: Headers): Promise<VisitGeo> => {
    const hint = geoFromHeaders(headers);
    if (hint.city && hint.region) return hint;
    if (!isPublicIP(ip)) return hint;
    const time = now();
    const saved = cache.get(ip);
    if (saved && saved.expires > time) return { ...hint, ...saved.value };
    const active = pending.get(ip);
    if (active) return { ...hint, ...await active };
    if (time - windowStart >= 60000) { windowStart = time; requests = 0; }
    if (time < blockedUntil || requests >= 40) return hint;
    requests++;
    const lookup = (async (): Promise<VisitGeo> => {
      let value: VisitGeo = {};
      try {
        const response = await fetcher(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,city,regionName,country,lat,lon,hosting`, { signal: AbortSignal.timeout(1500) });
        if (response.status === 429) blockedUntil = now() + 60000;
        if (response.ok) {
          const data = await response.json();
          if (data.status === 'success') value = {
            city: typeof data.city === 'string' ? data.city.slice(0, 100) : undefined,
            region: typeof data.regionName === 'string' ? data.regionName.slice(0, 100) : undefined,
            country: typeof data.country === 'string' ? data.country.slice(0, 100) : undefined,
            lat: typeof data.lat === 'number' ? data.lat : undefined,
            lon: typeof data.lon === 'number' ? data.lon : undefined,
            hosting: data.hosting === true,
          };
        } else await response.body?.cancel();
      } catch { /* Location failure must never prevent logging or an alert. */ }
      if (cache.size >= 500) { const oldest = cache.keys().next().value; if (oldest) cache.delete(oldest); }
      cache.set(ip, { value, expires: now() + (value.city ? 600000 : 60000) });
      return value;
    })();
    pending.set(ip, lookup);
    try { return { ...hint, ...await lookup }; } finally { pending.delete(ip); }
  };
}