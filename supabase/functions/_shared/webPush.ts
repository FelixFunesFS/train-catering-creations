/**
 * Encrypts a push message the way phones and browsers require (RFC 8291, aes128gcm).
 * Uses only Web Crypto, so it runs in the functions and in the tests.
 * A push sent without this is rejected by Apple, Google and Mozilla.
 */

const text = new TextEncoder();
// Newer TypeScript separates shared from plain buffers; these are always plain
const src = (bytes: Uint8Array) => bytes as BufferSource;

export function base64UrlToBytes(value: string): Uint8Array {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

export async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, length: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", src(ikm), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: src(salt), info: src(info) }, key, length * 8));
}

export const KEY_INFO = "WebPush: info\0";
export const CEK_INFO = "Content-Encoding: aes128gcm\0";
export const NONCE_INFO = "Content-Encoding: nonce\0";
const RECORD_SIZE = 4096;

/**
 * @param p256dh the device's public key, as stored with its subscription (base64url)
 * @param auth   the device's auth secret (base64url)
 * @returns the request body to POST with `Content-Encoding: aes128gcm`
 */
export async function encryptPushPayload(p256dh: string, auth: string, plaintext: Uint8Array): Promise<Uint8Array> {
  const devicePublic = base64UrlToBytes(p256dh);
  const authSecret = base64UrlToBytes(auth);
  if (plaintext.length > RECORD_SIZE - 86 - 17) throw new Error("Push message is too long");

  const deviceKey = await crypto.subtle.importKey("raw", src(devicePublic), { name: "ECDH", namedCurve: "P-256" }, false, []);
  const pair = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: deviceKey }, pair.privateKey, 256));

  const ikm = await hkdf(authSecret, shared, concatBytes(text.encode(KEY_INFO), devicePublic, serverPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(salt, ikm, text.encode(CEK_INFO), 16);
  const nonce = await hkdf(salt, ikm, text.encode(NONCE_INFO), 12);

  const aes = await crypto.subtle.importKey("raw", src(cek), "AES-GCM", false, ["encrypt"]);
  // 0x02 marks the last (only) record
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: src(nonce) }, aes, src(concatBytes(plaintext, new Uint8Array([2])))));

  const header = new Uint8Array(21);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, RECORD_SIZE);
  header[20] = serverPublic.length;
  return concatBytes(header, serverPublic, cipher);
}
