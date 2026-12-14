// @ts-ignore - bun test runner types are not part of the app tsconfig
import { describe, expect, test } from 'bun:test';
import { oneCharacterShortCandidates, parseVapidPrivateKey } from '../../supabase/functions/_shared/vapidKey';

const b64url = (b: Uint8Array) => Buffer.from(b).toString('base64url');

async function freshKey() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  return { jwk, pkcs8, d: jwk.d as string };
}

describe('saved web-push signing key', () => {
  test('every pasted form gives the same private number', async () => {
    const { jwk, pkcs8, d } = await freshKey();
    const hex = Buffer.from(d, 'base64url').toString('hex');
    const pem = `-----BEGIN PRIVATE KEY-----\n${Buffer.from(pkcs8).toString('base64')}\n-----END PRIVATE KEY-----`;
    const forms: Array<[string, string]> = [
      [` "${d}"\n`, 'raw'],
      [Buffer.from(d, 'base64url').toString('base64'), 'raw'],
      [hex, 'hex'],
      [JSON.stringify(jwk), 'jwk'],
      [b64url(pkcs8), 'der'],
      [pem, 'der'],
    ];
    for (const [saved, shape] of forms) {
      const key = parseVapidPrivateKey(saved);
      expect(key.shape).toBe(shape);
      expect(b64url(key.d)).toBe(d);
    }
  });

  test('something that is not a key is refused without echoing it', () => {
    expect(() => parseVapidPrivateKey('not-a-key-at-all')).toThrow(/unrecognised form/);
  });

  test('a key saved one character short still contains the real key among its completions', async () => {
    const { d } = await freshKey();
    for (const cut of [42, 0, 17]) {
      const short = d.slice(0, cut) + d.slice(cut + 1);
      const found = oneCharacterShortCandidates(short).some((c) => b64url(c) === d);
      expect(found).toBe(true);
    }
    expect(oneCharacterShortCandidates(d)).toEqual([]);
  });
});
