import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { z } from "https://esm.sh/zod@3.23.8";
import { internalHeaders } from "../_shared/security.ts";
import {
  ESTIMATE_ALERT_COOLDOWN_MINUTES, SURGE_WINDOW_MINUTES, estimateOpenedMessage, isAutomatedVisit,
  isCustomerOrTeamPath, isNearby, isSurgeStep, surgeMessage, visitMessage, type PushMessage,
} from "../_shared/visitorAlerts.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const VisitSchema = z.object({
  path: z.string().min(1).max(300),
  referrer: z.string().max(2000).nullish(),
  sessionId: z.string().min(8).max(100),
  userEmail: z.string().max(320).nullish(),
  // The estimate link's token, used only to name the customer in the alert; never stored
  token: z.string().uuid().nullish(),
});

interface GeoLocation {
  city?: string;
  region?: string;
  country?: string;
  lat?: number;
  lon?: number;
  hosting?: boolean;
}

// Parse user agent to extract device info
function parseUserAgent(userAgent: string): { deviceType: string; browser: string; os: string } {
  const ua = userAgent.toLowerCase();
  
  // Device type
  let deviceType = "Desktop";
  if (/mobile|android|iphone|ipad|ipod|blackberry|opera mini|iemobile/.test(ua)) {
    deviceType = ua.includes("ipad") || ua.includes("tablet") ? "Tablet" : "Mobile";
  }

  // Browser
  let browser = "Unknown";
  if (ua.includes("chrome") && !ua.includes("edg")) browser = "Chrome";
  else if (ua.includes("safari") && !ua.includes("chrome")) browser = "Safari";
  else if (ua.includes("firefox")) browser = "Firefox";
  else if (ua.includes("edg")) browser = "Edge";
  else if (ua.includes("opera") || ua.includes("opr")) browser = "Opera";

  // OS
  let os = "Unknown";
  if (ua.includes("windows")) os = "Windows";
  else if (ua.includes("mac")) os = "macOS";
  else if (ua.includes("iphone") || ua.includes("ipad")) os = "iOS";
  else if (ua.includes("android")) os = "Android";
  else if (ua.includes("linux")) os = "Linux";

  return { deviceType, browser, os };
}

// Get geolocation from IP (using free ip-api.com)
async function getGeoFromIP(ip: string): Promise<GeoLocation> {
  try {
    // Skip localhost/private IPs
    if (ip === "127.0.0.1" || ip.startsWith("192.168.") || ip.startsWith("10.") || ip === "::1") {
      return { city: "Local", region: "Development", country: "US" };
    }

    const response = await fetch(`http://ip-api.com/json/${ip}?fields=city,regionName,country,lat,lon,hosting`);
    if (!response.ok) {
      await response.text();
      return {};
    }
    
    const data = await response.json();
    return {
      city: data.city,
      region: data.regionName,
      country: data.country,
      lat: data.lat,
      lon: data.lon,
      hosting: data.hosting === true,
    };
  } catch (error) {
    console.error("Geo lookup failed:", error);
    return {};
  }
}

// Parse referrer to friendly name
function parseReferrer(referrer: string): string {
  if (!referrer) return "Direct";
  
  try {
    const url = new URL(referrer);
    const host = url.hostname.toLowerCase();
    
    if (host.includes("google")) return "Google";
    if (host.includes("facebook") || host.includes("fb.com")) return "Facebook";
    if (host.includes("instagram")) return "Instagram";
    if (host.includes("twitter") || host.includes("x.com")) return "X/Twitter";
    if (host.includes("bing")) return "Bing";
    if (host.includes("yahoo")) return "Yahoo";
    if (host.includes("linkedin")) return "LinkedIn";
    if (host.includes("pinterest")) return "Pinterest";
    if (host.includes("tiktok")) return "TikTok";
    if (host.includes("yelp")) return "Yelp";
    if (host.includes("weddingwire")) return "WeddingWire";
    if (host.includes("theknot")) return "The Knot";
    
    return host;
  } catch {
    return referrer.substring(0, 50);
  }
}

// Format page path to friendly name
function formatPageName(path: string): string {
  const pageNames: Record<string, string> = {
    "/": "Home",
    "/menu": "Menu",
    "/about": "About",
    "/gallery": "Gallery",
    "/reviews": "Reviews",
    "/faq": "FAQ",
    "/request-quote": "Quote Request",
    "/request-quote/regular": "Regular Event Quote",
    "/request-quote/wedding": "Wedding Quote",
    "/install": "Install App",
  };
  
  return pageNames[path] || path;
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

    const parsed = VisitSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return new Response(
        JSON.stringify({ error: parsed.error.flatten().fieldErrors }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
    const { path, referrer, sessionId, userEmail, token } = parsed.data;
    const json = (body: unknown) =>
      new Response(JSON.stringify(body), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // Get IP from headers (Supabase/Cloudflare provides this)
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
               req.headers.get("cf-connecting-ip") ||
               req.headers.get("x-real-ip") ||
               "unknown";
    const userAgent = req.headers.get("user-agent") || "";
    const { deviceType, browser, os } = parseUserAgent(userAgent);
    const geo = await getGeoFromIP(ip);
    const place = geo.city && geo.region ? `${geo.city}, ${geo.region}` : geo.city || geo.region || null;
    const locationStr = place || "Unknown location";
    const referrerSource = parseReferrer(referrer || "");
    // Search engines, test browsers and data-centre traffic are recorded but never counted or announced
    const automated = isAutomatedVisit(userAgent, geo.hosting);

    // Has this visitor been seen in the last day?
    const { data: existingVisit } = await supabaseClient
      .from("analytics_events")
      .select("id")
      .eq("session_id", sessionId)
      .eq("event_type", "page_visit")
      .gte("created_at", new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString())
      .limit(1)
      .maybeSingle();
    const isReturning = !!existingVisit;

    // A customer opening their estimate link: find whose it is
    let estimate: { id: string; quoteId: string | null; contactName: string | null; eventName: string | null } | null = null;
    let estimateRecentlyAnnounced = false;
    if (token && path.startsWith("/estimate")) {
      const { data: inv } = await supabaseClient
        .from("invoices")
        .select("id, quote_request_id, quote_requests!invoices_quote_request_id_fkey(contact_name, event_name)")
        .eq("customer_access_token", token)
        .maybeSingle();
      if (inv) {
        // deno-lint-ignore no-explicit-any
        const q = (inv as any).quote_requests;
        estimate = { id: inv.id, quoteId: inv.quote_request_id ?? null, contactName: q?.contact_name ?? null, eventName: q?.event_name ?? null };
        const { data: recent } = await supabaseClient
          .from("analytics_events")
          .select("id")
          .eq("event_type", "page_visit")
          .eq("entity_id", inv.id)
          .gte("created_at", new Date(Date.now() - ESTIMATE_ALERT_COOLDOWN_MINUTES * 60 * 1000).toISOString())
          .limit(1)
          .maybeSingle();
        estimateRecentlyAnnounced = !!recent;
      }
    }

    const { error: insertError } = await supabaseClient
      .from("analytics_events")
      .insert({
        event_type: "page_visit",
        entity_type: estimate ? "invoice" : "visitor",
        entity_id: estimate?.id ?? null,
        ip_address: ip,
        user_agent: userAgent,
        referrer: referrer || null,
        session_id: sessionId,
        metadata: {
          path,
          page_name: formatPageName(path),
          device_type: deviceType,
          browser,
          os,
          location: locationStr,
          geo,
          referrer_source: referrerSource,
          is_returning: isReturning,
          is_automated: automated,
          user_email: userEmail || null,
        },
      });
    if (insertError) console.error("Failed to log visit:", insertError);

    // Programs and signed-in team members are never announced
    if (automated || userEmail) return json({ success: true, tracked: true, notified: [] });

    // Each alert type goes only to the admins who switched it on (checked by send-push-notification)
    const alerts: { alertType: "visitor" | "visitor_surge" | "estimate_view"; message: PushMessage }[] = [];

    if (estimate) {
      if (!estimateRecentlyAnnounced) {
        alerts.push({
          alertType: "estimate_view",
          message: estimateOpenedMessage({ ...estimate, place, invoiceId: estimate.id }),
        });
      }
    } else if (!isCustomerOrTeamPath(path)) {
      // Every visit: once when someone arrives, and again if they reach a quote form
      if (!isReturning || path.includes("request-quote")) {
        alerts.push({
          alertType: "visitor",
          message: visitMessage({ place, path, device: deviceType, source: referrerSource, sessionId }),
        });
      }
      // Busy spell: several nearby visitors from one town in a short time
      if (!isReturning && geo.city && isNearby(geo.region)) {
        const { data: recentVisits } = await supabaseClient
          .from("analytics_events")
          .select("session_id")
          .eq("event_type", "page_visit")
          .eq("metadata->geo->>city", geo.city)
          .eq("metadata->>is_automated", "false")
          .gte("created_at", new Date(Date.now() - SURGE_WINDOW_MINUTES * 60 * 1000).toISOString())
          .limit(1000);
        const visitors = new Set((recentVisits || []).map((r) => r.session_id)).size;
        if (isSurgeStep(visitors)) {
          alerts.push({ alertType: "visitor_surge", message: surgeMessage(geo.city, visitors) });
        }
      }
    }

    const notified: string[] = [];
    for (const { alertType, message } of alerts) {
      const { error: pushError } = await supabaseClient.functions.invoke("send-push-notification", {
        headers: internalHeaders(),
        body: {
          alertType,
          payload: {
            title: message.title,
            body: message.body,
            icon: "/icon-192.png",
            badge: "/icon-192.png",
            tag: message.tag,
            data: { url: message.url },
          },
        },
      });
      if (pushError) console.error(`Push failed (${alertType}):`, pushError);
      else notified.push(alertType);
    }

    return json({ success: true, tracked: true, notified });
  } catch (error) {
    console.error("Track visitor error:", error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : String(error) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
