// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, it } from 'bun:test';
import {
  alertDestination, alertDetailsUrl, readAlertDetails, describeBuzz, estimateOpenedMessage, quoteRequestMessage, inQuietHours, isAutomatedVisit, isCustomerOrTeamPath,
  isNearby, isPwaVisit, isSurgeStep, surgeMessage, visitMessage,
} from '../../supabase/functions/_shared/visitorAlerts';
import {
  base64UrlToBytes, CEK_INFO, concatBytes, encryptPushPayload, hkdf, KEY_INFO, NONCE_INFO,
} from '../../supabase/functions/_shared/webPush';

describe('who counts as a visitor', () => {
  it('omits PWA links from visitor notifications, including signed-out team links', () => {
    for (const path of ['/admin', '/admin/auth', '/admin/alert?t=Hi', '/staff', '/staff/', '/install']) {
      expect(isPwaVisit(path)).toBe(true);
      expect(isCustomerOrTeamPath(path)).toBe(true);
    }
    expect(isPwaVisit('/administrator')).toBe(false);
  });
  it('omits installed-app usage but preserves public browser visits and customer estimate paths', () => {
    expect(isPwaVisit('/menu', true)).toBe(true);
    for (const path of ['/', '/menu', '/request-quote', '/estimate', '/card']) {
      expect(isPwaVisit(path, false)).toBe(false);
    }
  });
  it('ignores search engines, test browsers and data-centre traffic', () => {
    expect(isAutomatedVisit('Mozilla/5.0 (compatible; bingbot/2.0)')).toBe(true);
    expect(isAutomatedVisit('Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/147.0')).toBe(true);
    expect(isAutomatedVisit('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0', true)).toBe(true);
    expect(isAutomatedVisit('')).toBe(true);
  });
  it('keeps a real phone', () => {
    expect(isAutomatedVisit('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Safari/605.1.15')).toBe(false);
  });
  it('treats the Carolinas and Georgia as nearby', () => {
    expect(isNearby('South Carolina')).toBe(true);
    expect(isNearby('North Carolina')).toBe(true);
    expect(isNearby('Georgia')).toBe(true);
    expect(isNearby('Virginia')).toBe(false);
    expect(isNearby(null)).toBe(false);
  });
  it('does not count customer or team pages as website visits', () => {
    expect(isCustomerOrTeamPath('/estimate')).toBe(true);
    expect(isCustomerOrTeamPath('/payment-success')).toBe(true);
    expect(isCustomerOrTeamPath('/staff')).toBe(true);
    expect(isCustomerOrTeamPath('/menu')).toBe(false);
  });
});

describe('busy spell alerts', () => {
  it('fires at 5 nearby visitors, then at each doubling', () => {
    const fired = Array.from({ length: 45 }, (_, i) => i + 1).filter(isSurgeStep);
    expect(fired).toEqual([5, 10, 20, 40]);
  });
});

describe('quiet hours', () => {
  it('covers a window inside one day', () => {
    expect(inQuietHours('13:30', '13:00:00', '14:00:00')).toBe(true);
    expect(inQuietHours('14:00', '13:00:00', '14:00:00')).toBe(false);
  });
  it('covers a window that runs past midnight', () => {
    expect(inQuietHours('23:15', '22:00', '07:00')).toBe(true);
    expect(inQuietHours('06:59', '22:00', '07:00')).toBe(true);
    expect(inQuietHours('12:00', '22:00', '07:00')).toBe(false);
  });
  it('is off when no window is set', () => {
    expect(inQuietHours('23:15', null, null)).toBe(false);
  });
});

describe('alert wording', () => {
  it('names the place, page and source of a visit', () => {
    const m = visitMessage({ place: 'North Charleston, South Carolina', path: '/menu', device: 'Mobile', source: 'Google', sessionId: 's1' });
    expect(m.body).toBe('Someone near North Charleston, South Carolina is on the menu (Mobile, from Google)');
    expect(m.tag).toBe('visit-s1');
  });
  it('names the customer and event when an estimate is opened', () => {
    const m = estimateOpenedMessage({ contactName: 'Felix Ramos', eventName: 'Ellis Family Reunion', place: 'North Charleston, South Carolina', invoiceId: 'i1' });
    expect(m.body).toBe('Felix Ramos is looking at the estimate for Ellis Family Reunion (near North Charleston, South Carolina)');
  });
  it('counts a busy spell', () => {
    expect(surgeMessage('Summerville', 10).body).toBe('10 visitors from around Summerville in the last 2 hours');
  });
});

describe('what a tapped alert opens', () => {
  it('opens the event the alert is about', () => {
    expect(estimateOpenedMessage({ contactName: 'Felix Ramos', eventName: 'Reunion', place: null, invoiceId: 'i1', quoteId: 'q1' }).url).toBe('/admin/event/q1');
    expect(alertDestination('/admin/event/q1', true)).toBe('/admin/event/q1');
  });
  it('opens the admin home when the admin switched it off', () => {
    expect(alertDestination('/admin/event/q1', false)).toBe('/admin');
  });
  it('never leaves the admin or staff area', () => {
    expect(alertDestination('https://example.com/admin', true)).toBe('/admin');
    expect(alertDestination('/administrator', true)).toBe('/admin');
    expect(alertDestination(undefined, true)).toBe('/admin');
  });
  it('shows the details on tap, with the event one more tap away', () => {
    const url = alertDetailsUrl({ title: 'Payment received: $850.00', body: 'Marcus Jenkins · INV-2026-0314', link: '/admin/event/q1', sentAt: '2026-12-14T21:30:00.000Z' });
    expect(url.startsWith('/admin/alert?')).toBe(true);
    expect(readAlertDetails(url.slice(url.indexOf('?')))).toEqual({
      title: 'Payment received: $850.00', body: 'Marcus Jenkins · INV-2026-0314', sentAt: '2026-12-14T21:30:00.000Z', link: '/admin/event/q1',
    });
  });
  it('gives a website-visit alert, or one with the link switched off, details only', () => {
    const url = alertDetailsUrl({ title: 'Website visitor', body: 'Someone near Charleston', link: alertDestination('/admin/event/q1', false), sentAt: '2026-12-14T21:30:00.000Z' });
    expect(readAlertDetails(url.slice(url.indexOf('?'))).link).toBeNull();
  });
  it('drops a link that leaves the admin area', () => {
    expect(readAlertDetails('?t=Hi&b=There&to=https%3A%2F%2Fexample.com').link).toBeNull();
    expect(readAlertDetails('?t=Hi&b=There&to=%2F%2Fexample.com').link).toBeNull();
  });
  it('puts a new request in full on the lock screen', () => {
    const m = quoteRequestMessage({ id: 'q9', contactName: 'Alyssa Cortellino', eventName: 'Graduation', guestCount: 85, eventDate: '2027-05-22', location: 'Summerville' });
    expect(m.title).toBe('New catering request: 85 guests');
    expect(m.body).toBe('Alyssa Cortellino · Graduation · May 22 · Summerville');
    expect(m.url).toBe('/admin/event/q9');
  });
});

describe('website visits after an event', () => {
  it('lists the count and the top towns once the 2 days are over', () => {
    expect(describeBuzz({ nearby_visitors: 10, window_open: false, places: [{ place: 'Summerville', visitors: 4 }, { place: 'Charleston', visitors: 2 }] }))
      .toBe('10 nearby website visitors in the 2 days after · Summerville 4, Charleston 2');
  });
  it('says "so far" while the 2 days are still running', () => {
    expect(describeBuzz({ nearby_visitors: 1, window_open: true, places: [] })).toBe('1 nearby website visitor so far');
  });
  it('says nothing for an event that just started with no visits, and says none afterwards', () => {
    expect(describeBuzz({ nearby_visitors: 0, window_open: true, places: [] })).toBeNull();
    expect(describeBuzz({ nearby_visitors: 0, window_open: false, places: [] })).toBe('No nearby website visitors in the 2 days after');
    expect(describeBuzz(undefined)).toBeNull();
  });
});

describe('push message encryption', () => {
  const toB64Url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

  it('produces a body the receiving device can open', async () => {
    const device = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits'])) as CryptoKeyPair;
    const devicePublic = new Uint8Array(await crypto.subtle.exportKey('raw', device.publicKey));
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const message = JSON.stringify({ title: 'Estimate opened', body: 'Felix Ramos is looking at the estimate' });

    const body = await encryptPushPayload(toB64Url(devicePublic), toB64Url(auth), new TextEncoder().encode(message));

    // The device's side of RFC 8291
    const salt = body.slice(0, 16);
    expect(new DataView(body.buffer, body.byteOffset).getUint32(16)).toBe(4096);
    expect(body[20]).toBe(65);
    const serverPublic = body.slice(21, 86);
    const serverKey = await crypto.subtle.importKey('raw', serverPublic as BufferSource, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: serverKey }, device.privateKey, 256));
    const enc = new TextEncoder();
    const ikm = await hkdf(auth, shared, concatBytes(enc.encode(KEY_INFO), devicePublic, serverPublic), 32);
    const cek = await hkdf(salt, ikm, enc.encode(CEK_INFO), 16);
    const nonce = await hkdf(salt, ikm, enc.encode(NONCE_INFO), 12);
    const aes = await crypto.subtle.importKey('raw', cek as BufferSource, 'AES-GCM', false, ['decrypt']);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce as BufferSource }, aes, body.slice(86) as BufferSource));

    expect(plain[plain.length - 1]).toBe(2);
    expect(new TextDecoder().decode(plain.slice(0, -1))).toBe(message);
    expect(base64UrlToBytes(toB64Url(auth))).toEqual(auth);
  });
});

it('an area from the device time zone reads "in", a town reads "near"', () => {
  const base = { path: '/', device: 'Mobile', source: null, sessionId: 'abcdefgh' };
  expect(visitMessage({ ...base, place: 'the Eastern time zone (mobile network)' }).body).toContain('Someone in the Eastern time zone (mobile network) is on');
  expect(visitMessage({ ...base, place: 'Mount Pleasant, South Carolina' }).body).toContain('Someone near Mount Pleasant, South Carolina');
});
