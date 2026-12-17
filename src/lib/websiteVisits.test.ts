// @ts-ignore bun is the project's test runner
import { expect, test } from 'bun:test';
import { groupSources, inquiryRate, percentChange, sourceLabel, visitFacts, visitLabel, visitsRange, VISITS_PAGE_SIZE } from './websiteVisits';
import { EDITOR_REFERRER_PATTERN, NOT_COUNTED_PATH_PATTERN } from '../../supabase/functions/_shared/visitorAlerts';
import { createGeoResolver, isPublicIP } from '../../supabase/functions/_shared/visitGeo';

test('history pages hold 25 visits plus one lookahead without overlap', () => {
  expect(VISITS_PAGE_SIZE).toBe(25);
  expect(visitsRange(0)).toEqual({ start: 0, end: 25 });
  expect(visitsRange(1)).toEqual({ start: 25, end: 50 });
});
test('private visits retain explicit unknown location and source', () => {
  const v = visitFacts({ id: '1', created_at: '', user_agent: 'iPhone Safari', counted: true, metadata: { path: '/', location: 'Unknown location' } });
  expect(v.location).toBe('Location unavailable');
  expect(v.source).toBe('Direct / not shared');
});
test('history labels follow the counted flag the database returns', () => {
  const base = { id: '1', created_at: '', user_agent: 'Safari' };
  expect(visitLabel({ ...base, counted: false, metadata: { is_returning: true } })).toBe('Not counted');
  expect(visitLabel({ ...base, counted: true, metadata: { is_returning: true } })).toBe('Returning');
  expect(visitLabel({ ...base, counted: true, metadata: {} })).toBe('New visitor');
});
test('team, installed-app and customer pages never count; public pages do', () => {
  const re = new RegExp(NOT_COUNTED_PATH_PATTERN, 'i');
  for (const p of ['/admin', '/admin?view=visits', '/staff', '/install', '/estimate', '/approve', '/payment-success']) expect(re.test(p)).toBe(true);
  for (const p of ['/', '/menu', '/request-quote/wedding', '/administrators-guide']) expect(re.test(p)).toBe(false);
});
test('editor and preview referrers are not real visitors', () => {
  const re = new RegExp(EDITOR_REFERRER_PATTERN, 'i');
  for (const r of ['lovable.dev', 'c4c8d2d1.lovableproject.com', 'id-preview--abc.lovable.app']) expect(re.test(r)).toBe(true);
  for (const r of ['Google', 'Facebook', 'www.soultrainseatery.com', 'Direct']) expect(re.test(r)).toBe(false);
});
test('own site and direct read as word of mouth, and merge in source totals', () => {
  expect(sourceLabel('www.soultrainseatery.com')).toBe('Direct / word of mouth');
  expect(sourceLabel('duckduckgo.com')).toBe('Duckduckgo');
  expect(groupSources([{ source: 'Direct', visitors: 4 }, { source: 'www.soultrainseatery.com', visitors: 2 }, { source: 'Google', visitors: 5 }]))
    .toEqual([{ source: 'Direct / word of mouth', visitors: 6 }, { source: 'Google', visitors: 5 }]);
});
test('period comparison and inquiry rate', () => {
  expect(percentChange(118, 100)).toBe(18);
  expect(percentChange(5, 0)).toBeNull();
  expect(inquiryRate(3, 251)).toBe(1.2);
  expect(inquiryRate(1, 0)).toBeNull();
});
test('private network addresses are not sent to the location provider', () => {
  for (const ip of ['127.0.0.1', '192.168.1.1', '172.20.1.1', '100.64.0.1', '::1', 'fd00::1', 'unknown']) expect(isPublicIP(ip)).toBe(false);
  expect(isPublicIP('8.8.8.8')).toBe(true);
});
test('complete location headers avoid the external lookup', async () => {
  let calls = 0;
  const resolver = createGeoResolver((async () => { calls++; return new Response('{}'); }) as typeof fetch);
  expect(await resolver('8.8.8.8', new Headers({ 'cf-ipcity': 'Charleston', 'cf-region': 'South Carolina' }))).toMatchObject({ city: 'Charleston', region: 'South Carolina' });
  expect(calls).toBe(0);
});
test('repeat lookups are cached and failures preserve regional hints', async () => {
  let calls = 0;
  const resolver = createGeoResolver((async () => { calls++; throw new Error('timeout'); }) as typeof fetch);
  const headers = new Headers({ 'cf-region': 'South Carolina' });
  expect(await resolver('8.8.8.8', headers)).toMatchObject({ region: 'South Carolina' });
  await resolver('8.8.8.8', headers);
  expect(calls).toBe(1);
});
test('provider throttling stops subsequent lookups for a minute', async () => {
  let calls = 0, now = 100000;
  const resolver = createGeoResolver((async () => { calls++; return new Response('', { status: 429 }); }) as typeof fetch, () => now);
  await resolver('8.8.8.8', new Headers());
  await resolver('8.8.4.4', new Headers());
  expect(calls).toBe(1);
  now += 60001;
  await resolver('8.8.4.4', new Headers());
  expect(calls).toBe(2);
});
import { describePlace, timeZoneArea } from '../../supabase/functions/_shared/visitGeo';

test('a home or office address in the same time zone keeps its town', () => {
  const r = describePlace({ city: 'Mount Pleasant', region: 'South Carolina', timeZone: 'America/New_York' }, 'America/New_York');
  expect(r.place).toBe('Mount Pleasant, South Carolina');
  expect(r.geo.approximate).toBeUndefined();
});

test('a phone-carrier address far away is replaced by the device time zone', () => {
  const r = describePlace({ city: 'Houston', region: 'Texas', country: 'United States', mobile: true, timeZone: 'America/Chicago' }, 'America/New_York');
  expect(r.place).toBe('the Eastern time zone (mobile network)');
  expect(r.geo.city).toBeUndefined();
  expect(r.geo.region).toBeUndefined();
  expect(r.geo.approximate).toBe(true);
});

test('a time-zone mismatch alone hides the town, and a relay is named', () => {
  expect(describePlace({ city: 'Chicago', region: 'Illinois', timeZone: 'America/Chicago' }, 'America/New_York').place)
    .toBe('the Eastern time zone (town not shared)');
  expect(describePlace({ city: 'Atlanta', region: 'Georgia', proxy: true, timeZone: 'America/New_York' }, 'America/New_York').place)
    .toBe('the Eastern time zone (private relay)');
});

test('a phone-carrier address with no device time zone names no place', () => {
  expect(describePlace({ city: 'Houston', region: 'Texas', mobile: true }, null).place).toBeNull();
});

test('an out-of-state visitor whose device agrees keeps their town', () => {
  expect(describePlace({ city: 'Columbus', region: 'Ohio', timeZone: 'America/New_York' }, 'America/Detroit').place).toBe('Columbus, Ohio');
});

test('time zones read as plain areas and junk is refused', () => {
  expect(timeZoneArea('America/Indiana/Knox')).toBe('Central time zone');
  expect(timeZoneArea('Europe/London')).toBe('London time zone');
  expect(timeZoneArea('<script>')).toBeNull();
});
