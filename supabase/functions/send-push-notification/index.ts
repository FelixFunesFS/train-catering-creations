import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { requireAdminOrInternal } from '../_shared/security.ts';
import { encryptPushPayload } from '../_shared/webPush.ts';
import { cleanKey, oneCharacterShortCandidates, parseVapidPrivateKey } from '../_shared/vapidKey.ts';
import { alertDestination, alertDetailsUrl, inQuietHours } from '../_shared/visitorAlerts.ts';

// Which switch in an admin's notification settings covers each kind of alert
const ALERT_COLUMNS: Record<string, string> = {
  visitor: 'visitor_alerts',
  visitor_surge: 'visitor_surge_alerts',
  estimate_view: 'estimate_view_alerts',
  quote: 'quote_alerts',
  payment: 'payment_alerts',
};

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

interface PushPayload {
  title: string;
  body: string;
  icon?: string;
  badge?: string;
  data?: Record<string, unknown>;
  tag?: string;
}

interface PushSubscription {
  endpoint: string;
  p256dh: string;
  auth: string;
}

// Convert base64url to Uint8Array
function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padding = "=".repeat((4 - (base64Url.length % 4)) % 4);
  const base64 = (base64Url + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// Convert Uint8Array to base64url
function uint8ArrayToBase64Url(uint8Array: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < uint8Array.length; i++) {
    binary += String.fromCharCode(uint8Array[i]);
  }
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

// Sign JWT using ECDSA P-256
async function signVapidJwt(
  audience: string,
  subject: string,
  privateKeyBase64: string,
  publicKeyBase64: string
): Promise<string> {
  const header = { typ: "JWT", alg: "ES256" };
  const now = Math.floor(Date.now() / 1000);
  const payload = {
    aud: audience,
    exp: now + 12 * 60 * 60, // 12 hours
    sub: subject,
  };

  const headerB64 = uint8ArrayToBase64Url(
    new TextEncoder().encode(JSON.stringify(header))
  );
  const payloadB64 = uint8ArrayToBase64Url(
    new TextEncoder().encode(JSON.stringify(payload))
  );

  const signatureInput = `${headerB64}.${payloadB64}`;

  const cryptoKey = await importVapidPrivateKey(privateKeyBase64, publicKeyBase64);

  // Sign the JWT
  const signatureArrayBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    cryptoKey,
    new TextEncoder().encode(signatureInput)
  );

  // Convert DER signature to raw format (r || s)
  const derSignature = new Uint8Array(signatureArrayBuffer);
  const rawSignature = derToRaw(derSignature);
  
  const signatureB64 = uint8ArrayToBase64Url(rawSignature);

  return `${headerB64}.${payloadB64}.${signatureB64}`;
}

// Convert DER encoded ECDSA signature to raw format (r || s)
function derToRaw(der: Uint8Array): Uint8Array {
  // DER format: 0x30 [total-len] 0x02 [r-len] [r] 0x02 [s-len] [s]
  // We need to extract r and s and pad them to 32 bytes each
  
  // If it's already 64 bytes, it might already be raw format
  if (der.length === 64) {
    return der;
  }
  
  let offset = 0;
  
  // Skip the SEQUENCE tag and length
  if (der[offset] !== 0x30) {
    // Not DER format, return as-is
    return der;
  }
  offset++;
  
  // Skip the total length (might be 1 or 2 bytes)
  if (der[offset] & 0x80) {
    offset += (der[offset] & 0x7f) + 1;
  } else {
    offset++;
  }
  
  // Read r
  if (der[offset] !== 0x02) throw new Error("Invalid DER signature: expected INTEGER for r");
  offset++;
  const rLen = der[offset++];
  let rStart = offset;
  let rBytes = rLen;
  
  // Skip leading zero if present (added for positive number)
  if (der[rStart] === 0x00 && rLen > 32) {
    rStart++;
    rBytes--;
  }
  offset += rLen;
  
  // Read s
  if (der[offset] !== 0x02) throw new Error("Invalid DER signature: expected INTEGER for s");
  offset++;
  const sLen = der[offset++];
  let sStart = offset;
  let sBytes = sLen;
  
  // Skip leading zero if present
  if (der[sStart] === 0x00 && sLen > 32) {
    sStart++;
    sBytes--;
  }
  
  // Create 64-byte raw signature (32 bytes r + 32 bytes s)
  const raw = new Uint8Array(64);
  
  // Copy r, padding with zeros on the left if needed
  raw.set(der.slice(rStart, rStart + Math.min(rBytes, 32)), 32 - Math.min(rBytes, 32));
  
  // Copy s, padding with zeros on the left if needed  
  raw.set(der.slice(sStart, sStart + Math.min(sBytes, 32)), 64 - Math.min(sBytes, 32));
  
  return raw;
}

/** "mailto: <a@b.com" and similar become "mailto:a@b.com"; push services refuse a malformed contact. */
function cleanSubject(value: string): string {
  const v = value.trim();
  if (/^https:\/\//i.test(v)) return v;
  const email = v.match(/[^\s<>:"']+@[^\s<>:"']+/);
  return email ? `mailto:${email[0]}` : "mailto:soultrainseatery@gmail.com";
}

/**
 * The VAPID private key as a signing key, paired with the public key's two halves.
 * A test signature is checked against the public key first: a pair that does not
 * match is refused by every push service, so say so here instead.
 */
let signingKey: Promise<CryptoKey> | null = null;
function importVapidPrivateKey(privateKey: string, publicKey: string): Promise<CryptoKey> {
  signingKey ??= (async () => {
    const algorithm = { name: "ECDSA", namedCurve: "P-256" };
    const pub = base64UrlToUint8Array(cleanKey(publicKey));
    if (pub.length !== 65 || pub[0] !== 4) throw new Error(`VAPID public key is not a 65-byte P-256 point (${pub.length} bytes)`);
    const x = uint8ArrayToBase64Url(pub.slice(1, 33));
    const y = uint8ArrayToBase64Url(pub.slice(33, 65));
    const verifier = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x, y }, algorithm, false, ["verify"]);
    const probe = new TextEncoder().encode("vapid-pair-check");
    // The signing key for this private number, or null when it does not belong to the public key
    const paired = async (d: Uint8Array): Promise<CryptoKey | null> => {
      try {
        const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: uint8ArrayToBase64Url(d), x, y }, algorithm, false, ["sign"]);
        const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, probe);
        return (await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, verifier, sig, probe)) ? key : null;
      } catch {
        return null;
      }
    };

    let parsed: ReturnType<typeof parseVapidPrivateKey> | null = null;
    let parseError: unknown = null;
    try { parsed = parseVapidPrivateKey(privateKey); } catch (e) { parseError = e; }
    if (parsed) {
      const key = await paired(parsed.d);
      console.log(`[Push] VAPID private key form: ${parsed.shape}; matches public key: ${!!key}`);
      if (!key) throw new Error("VAPID private key does not belong to the VAPID public key");
      return key;
    }
    // Saved one character short: find the one completion the public key confirms
    for (const d of oneCharacterShortCandidates(privateKey)) {
      const key = await paired(d);
      if (key) {
        console.log("[Push] VAPID private key was saved one character short; completed from the public key");
        return key;
      }
    }
    throw parseError;
  })();
  signingKey.catch(() => { signingKey = null; });
  return signingKey;
}

// Send an encrypted push message (RFC 8291) signed with the VAPID key
async function sendPush(
  subscription: PushSubscription,
  payload: PushPayload,
  vapidPublicKey: string,
  vapidPrivateKey: string,
  vapidSubject: string
): Promise<{ success: boolean; error?: string; statusCode?: number }> {
  try {
    const url = new URL(subscription.endpoint);
    const audience = `${url.protocol}//${url.host}`;

    // Generate properly signed VAPID JWT
    const jwt = await signVapidJwt(audience, vapidSubject, vapidPrivateKey, vapidPublicKey);

    console.log(`[Push] Sending to ${subscription.endpoint.substring(0, 50)}...`);

    const body = await encryptPushPayload(
      subscription.p256dh,
      subscription.auth,
      new TextEncoder().encode(JSON.stringify(payload)),
    );

    const response = await fetch(subscription.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Encoding": "aes128gcm",
        "Authorization": `vapid t=${jwt}, k=${cleanKey(vapidPublicKey)}`,
        "TTL": "86400",
        "Urgency": "normal",
      },
      body,
    });

    if (!response.ok) {
      const errorText = await response.text();
      console.error(`[Push] Failed: ${response.status} - ${errorText}`);
      
      // Handle gone subscriptions (410 = subscription expired)
      if (response.status === 410 || response.status === 404) {
        return { success: false, error: "subscription_expired", statusCode: response.status };
      }
      
      return { success: false, error: errorText, statusCode: response.status };
    }

    await response.text();
    console.log(`[Push] Success for endpoint`);
    return { success: true };
  } catch (error) {
    console.error("[Push] Error:", error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Only admins or other server functions may call this
    const denied = await requireAdminOrInternal(req, corsHeaders);
    if (denied) return denied;

    const { userId, userIds, payload, alertType } = await req.json();

    const VAPID_PUBLIC_KEY = Deno.env.get("VAPID_PUBLIC_KEY");
    const VAPID_PRIVATE_KEY = Deno.env.get("VAPID_PRIVATE_KEY");
    const VAPID_SUBJECT = cleanSubject(Deno.env.get("VAPID_SUBJECT") || "");

    if (!VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY) {
      console.error("VAPID keys not configured");
      return new Response(
        JSON.stringify({ error: "Push notifications not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`[Push] VAPID configured, subject: ${VAPID_SUBJECT}`);

    // Get target user IDs
    let targetUserIds: string[] = [];
    
    if (userId) {
      targetUserIds = [userId];
    } else if (userIds && Array.isArray(userIds)) {
      targetUserIds = userIds;
    } else if (alertType) {
      // Get all admins who want this type of alert
      const { data: prefs, error: prefsError } = await supabaseClient
        .from("admin_notification_preferences")
        .select("user_id")
        .eq(ALERT_COLUMNS[alertType] ?? "payment_alerts", true);

      if (prefsError) {
        console.error("Error fetching preferences:", prefsError);
        throw prefsError;
      }

      targetUserIds = prefs?.map((p) => p.user_id) || [];

      // Quiet hours are set in Charleston time and may run past midnight
      const currentTime = new Intl.DateTimeFormat("en-GB", {
        timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false,
      }).format(new Date());

      const { data: quietPrefs } = await supabaseClient
        .from("admin_notification_preferences")
        .select("user_id, quiet_hours_start, quiet_hours_end")
        .in("user_id", targetUserIds);

      const inQuiet = (quietPrefs || [])
        .filter((p) => inQuietHours(currentTime, p.quiet_hours_start, p.quiet_hours_end))
        .map((p) => p.user_id);
      targetUserIds = targetUserIds.filter((id) => !inQuiet.includes(id));
    }

    if (targetUserIds.length === 0) {
      console.log("No target users for push notification");
      return new Response(
        JSON.stringify({ success: true, sent: 0, message: "No target users" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`[Push] Target users: ${targetUserIds.length}`);

    // Get all subscriptions for target users
    const { data: subscriptions, error: subError } = await supabaseClient
      .from("push_subscriptions")
      .select("*")
      .in("user_id", targetUserIds);

    if (subError) {
      console.error("Error fetching subscriptions:", subError);
      throw subError;
    }

    if (!subscriptions || subscriptions.length === 0) {
      console.log("No push subscriptions found for users:", targetUserIds);
      return new Response(
        JSON.stringify({ success: true, sent: 0, message: "No subscriptions" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    console.log(`[Push] Sending to ${subscriptions.length} subscription(s)`);

    // Admins who switched the event link off get the details with no link
    const { data: tapPrefs } = await supabaseClient
      .from("admin_notification_preferences")
      .select("user_id, open_alert_details")
      .in("user_id", targetUserIds);
    const opensHome = new Set((tapPrefs || []).filter((p) => p.open_alert_details === false).map((p) => p.user_id));

    // A tap shows the alert's own details; the event is one more tap from there
    const sentAt = new Date().toISOString();
    const results = await Promise.all(
      subscriptions.map(async (sub) => {
        const link = alertDestination(payload?.data?.url, !opensHome.has(sub.user_id));
        const details = alertDetailsUrl({ title: payload?.title, body: payload?.body, link, sentAt });
        const result = await sendPush(
          { endpoint: sub.endpoint, p256dh: sub.p256dh, auth: sub.auth },
          { ...payload, data: { ...(payload?.data ?? {}), url: link, details } },
          VAPID_PUBLIC_KEY,
          VAPID_PRIVATE_KEY,
          VAPID_SUBJECT
        );

        // Update last_used_at on success
        if (result.success) {
          await supabaseClient
            .from("push_subscriptions")
            .update({ last_used_at: new Date().toISOString() })
            .eq("id", sub.id);
        }

        // Remove expired subscriptions
        if (result.error === "subscription_expired") {
          console.log(`[Push] Removing expired subscription: ${sub.id}`);
          await supabaseClient
            .from("push_subscriptions")
            .delete()
            .eq("id", sub.id);
        }

        return { subscriptionId: sub.id, ...result };
      })
    );

    const successful = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;

    console.log(`[Push] Results: ${successful} successful, ${failed} failed`);

    return new Response(
      JSON.stringify({ 
        success: true, 
        sent: successful, 
        failed,
        results 
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    console.error("Send push notification error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
