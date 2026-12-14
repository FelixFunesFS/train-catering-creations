// @ts-ignore bun is the project's test runner
import { expect, test } from 'bun:test';
import { visitFacts, visitsRange, VISITS_PAGE_SIZE } from './websiteVisits';
import { createGeoResolver, isPublicIP } from '../../supabase/functions/_shared/visitGeo';

test('history pages hold 25 visits plus one lookahead without overlap', () => {
  expect(VISITS_PAGE_SIZE).toBe(25);
  expect(visitsRange(0)).toEqual({ start: 0, end: 25 });
  expect(visitsRange(1)).toEqual({ start: 25, end: 50 });
});
test('private visits retain explicit unknown location and source', () => {
  const v = visitFacts({ id: '1', created_at: '', user_agent: 'iPhone Safari', metadata: { path: '/', location: 'Unknown location' } });
  expect(v.location).toBe('Location unavailable');
  expect(v.source).toBe('Direct / not shared');
  expect(v.excluded).toBe(false);
});
test('history marks team, automated and customer visits as not counted', () => {
  for (const metadata of [{ path: '/estimate' }, { user_email: 'team@example.com' }, { is_automated: true }]) {
    expect(visitFacts({ id: '1', created_at: '', user_agent: 'Safari', metadata }).excluded).toBe(true);
  }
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