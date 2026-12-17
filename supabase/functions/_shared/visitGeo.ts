export interface VisitGeo {
  city?: string;
  region?: string;
  country?: string;
  lat?: number;
  lon?: number;
  hosting?: boolean;
  /** The address belongs to a phone carrier, whose traffic leaves from a regional hub, not the visitor's town */
  mobile?: boolean;
  /** A relay or VPN, such as iCloud Private Relay */
  proxy?: boolean;
  /** Time zone of the looked-up address */
  timeZone?: string;
  /** The town could not be trusted and was left out */
  approximate?: boolean;
}

const ZONE_AREAS: [RegExp, string][] = [
  [/^America\/(Chicago|Menominee|Winnipeg|North_Dakota\/.+|Indiana\/(Knox|Tell_City))$/, 'Central time zone'],
  [/^America\/(New_York|Detroit|Toronto|Indianapolis|Louisville|Indiana\/.+|Kentucky\/.+)$/, 'Eastern time zone'],
  [/^America\/(Denver|Boise|Phoenix|Edmonton)$/, 'Mountain time zone'],
  [/^America\/(Los_Angeles|Vancouver)$/, 'Pacific time zone'],
  [/^America\/(Anchorage|Juneau|Sitka|Nome|Yakutat|Metlakatla)$/, 'Alaska time zone'],
  [/^Pacific\/Honolulu$/, 'Hawaii time zone'],
];

/** "America/New_York" -> "Eastern time zone"; other zones are named after their city. */
export function timeZoneArea(timeZone?: string | null): string | null {
  const zone = timeZone?.trim();
  if (!zone || !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+){1,2}$/.test(zone)) return null;
  const known = ZONE_AREAS.find(([pattern]) => pattern.test(zone));
  return known ? known[1] : `${zone.split('/').pop()!.replace(/_/g, ' ')} time zone`;
}

/**
 * Names a town only when the address can be trusted to be near the visitor. A phone-carrier or relay
 * address, or one whose time zone disagrees with the visitor's own device, gets the device's time zone
 * instead, so a Charleston phone is never announced as Houston or Chicago.
 */
export function describePlace(geo: VisitGeo, deviceTimeZone?: string | null): { place: string | null; geo: VisitGeo } {
  const deviceArea = timeZoneArea(deviceTimeZone);
  const addressArea = timeZoneArea(geo.timeZone);
  const elsewhere = !!deviceArea && !!addressArea && deviceArea !== addressArea;
  if (!geo.mobile && !geo.proxy && !elsewhere) {
    return { place: geo.city && geo.region ? `${geo.city}, ${geo.region}` : geo.city || geo.region || null, geo };
  }
  const via = geo.mobile ? 'mobile network' : geo.proxy ? 'private relay' : 'town not shared';
  return {
    place: deviceArea ? `the ${deviceArea} (${via})` : null,
    geo: { country: geo.country, hosting: geo.hosting, mobile: geo.mobile, proxy: geo.proxy, timeZone: geo.timeZone, approximate: true },
  };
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
        const response = await fetcher(`http://ip-api.com/json/${encodeURIComponent(ip)}?fields=status,city,regionName,country,lat,lon,hosting,mobile,proxy,timezone`, { signal: AbortSignal.timeout(1500) });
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
            mobile: data.mobile === true,
            proxy: data.proxy === true,
            timeZone: typeof data.timezone === 'string' ? data.timezone.slice(0, 60) : undefined,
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