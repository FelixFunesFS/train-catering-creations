/**
 * Reads the saved web-push signing key whatever way it was pasted. Pure: no imports.
 * Every form comes down to the same 32-byte private number, which the caller pairs
 * with the public key. `shape` names the form for logs; it never contains key material.
 */

export interface VapidPrivateKey {
  d: Uint8Array;
  shape: 'raw' | 'hex' | 'jwk' | 'der';
}

export function bytesFromBase64(value: string): Uint8Array {
  const s = value.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Secrets are pasted by hand, so drop PEM lines, quotes, spaces and line breaks. */
export function cleanKey(value: string): string {
  return value.replace(/-----[A-Z ]+-----/g, '').replace(/["'\s]/g, '');
}

export function parseVapidPrivateKey(saved: string): VapidPrivateKey {
  const trimmed = saved.trim();

  // A JSON web key: {"kty":"EC","d":"..."}
  if (trimmed.startsWith('{')) {
    const d = bytesFromBase64(cleanKey(String(JSON.parse(trimmed).d ?? '')));
    if (d.length !== 32) throw new Error('VAPID private key: the JSON key has no 32-byte "d"');
    return { d, shape: 'jwk' };
  }

  const text = cleanKey(trimmed);

  // 64 hex digits
  if (/^[0-9a-fA-F]{64}$/.test(text)) {
    const d = new Uint8Array(32);
    for (let i = 0; i < 32; i++) d[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
    return { d, shape: 'hex' };
  }

  const bytes = bytesFromBase64(text);
  if (bytes.length === 32) return { d: bytes, shape: 'raw' };

  // A DER key (SEC1 "EC PRIVATE KEY" or PKCS#8, whole or cut short): the private
  // number is the first 32-byte octet string that follows a version integer.
  if (bytes[0] === 0x30) {
    for (let i = 0; i + 37 <= bytes.length; i++) {
      if (bytes[i] === 0x02 && bytes[i + 1] === 0x01 && bytes[i + 2] === 0x01 && bytes[i + 3] === 0x04 && bytes[i + 4] === 0x20) {
        return { d: bytes.slice(i + 5, i + 37), shape: 'der' };
      }
    }
  }

  throw new Error(`VAPID private key: unrecognised form (${bytes.length} bytes, ${text.length} characters)`);
}
