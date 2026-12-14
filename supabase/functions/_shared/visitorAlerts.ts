/**
 * Rules for website-visit alerts and the "website visits after an event" count.
 * Pure: no imports, so the visit tracker, the admin screen and the tests share one copy.
 * The same pattern, regions and window are passed to the get_event_buzz database function.
 */

/** Visits from these browsers are programs, not people. Plain alternation so SQL and JS read it the same way. */
export const AUTOMATED_AGENT_PATTERN =
  "bot|crawl|spider|headless|lighthouse|preview|facebookexternalhit|python|curl|wget|monitor";

/** Phones around Charleston often show up as Charlotte or Atlanta, so "nearby" covers all three states. */
export const NEARBY_REGIONS = ["South Carolina", "North Carolina", "Georgia"];

/** How long after an event starts its website visits are counted. */
export const BUZZ_WINDOW_HOURS = 48;

/** A busy spell: this many nearby visitors from one town within the window, then each doubling. */
export const SURGE_WINDOW_MINUTES = 120;
export const SURGE_FIRST_STEP = 5;

/** A customer who keeps their estimate open is announced once per hour at most. */
export const ESTIMATE_ALERT_COOLDOWN_MINUTES = 60;

export function isAutomatedVisit(userAgent: string | null | undefined, hosting = false): boolean {
  if (hosting) return true;
  if (!userAgent) return true;
  return new RegExp(AUTOMATED_AGENT_PATTERN, "i").test(userAgent);
}

export function isNearby(region: string | null | undefined): boolean {
  return !!region && NEARBY_REGIONS.includes(region);
}

/** True at 5, 10, 20, 40 ... so a busy afternoon sends a handful of alerts, not one per visitor. */
export function isSurgeStep(count: number): boolean {
  if (!Number.isInteger(count) || count < SURGE_FIRST_STEP) return false;
  let step = SURGE_FIRST_STEP;
  while (step < count) step *= 2;
  return step === count;
}

/** Times are "HH:MM" (seconds ignored). Handles a window that runs past midnight, such as 22:00 to 07:00. */
export function inQuietHours(now: string, start: string | null | undefined, end: string | null | undefined): boolean {
  if (!start || !end) return false;
  const n = now.slice(0, 5), s = start.slice(0, 5), e = end.slice(0, 5);
  if (s === e) return false;
  return s < e ? n >= s && n < e : n >= s || n < e;
}

/** Customer pages reached from an estimate link: these are customers, not new website visitors. */
export function isCustomerOrTeamPath(path: string): boolean {
  return /^\/(estimate|approve|payment|admin|staff)/.test(path);
}

const PAGE_NAMES: Record<string, string> = {
  "/": "the home page",
  "/menu": "the menu",
  "/about": "the About page",
  "/gallery": "the gallery",
  "/reviews": "the reviews",
  "/faq": "the FAQ",
  "/request-quote": "the quote request page",
  "/request-quote/regular": "the event quote form",
  "/request-quote/wedding": "the wedding quote form",
};

export function pageName(path: string): string {
  return PAGE_NAMES[path] ?? path;
}

export interface PushMessage {
  title: string;
  body: string;
  tag: string;
  url: string;
}

export function visitMessage(v: { place: string | null; path: string; device: string; source: string | null; sessionId: string }): PushMessage {
  const who = v.place ? `Someone near ${v.place}` : "Someone";
  const via = v.source && v.source !== "Direct" ? `, from ${v.source}` : "";
  return {
    title: "Website visitor",
    body: `${who} is on ${pageName(v.path)} (${v.device}${via})`,
    tag: `visit-${v.sessionId}`,
    url: "/admin",
  };
}

export function surgeMessage(city: string, count: number): PushMessage {
  return {
    title: "Busy spell on the website",
    body: `${count} visitors from around ${city} in the last ${SURGE_WINDOW_MINUTES / 60} hours`,
    tag: `surge-${city}`,
    url: "/admin",
  };
}

export function estimateOpenedMessage(e: { contactName: string | null; eventName: string | null; place: string | null; invoiceId: string }): PushMessage {
  const who = e.contactName || "A customer";
  const what = e.eventName ? `the estimate for ${e.eventName}` : "their estimate";
  return {
    title: "Estimate opened",
    body: `${who} is looking at ${what}${e.place ? ` (near ${e.place})` : ""}`,
    tag: `estimate-${e.invoiceId}`,
    url: "/admin?view=events",
  };
}

export interface EventBuzz {
  nearby_visitors: number;
  places: { place: string; visitors: number }[] | null;
  window_open: boolean;
}

/** One quiet line for a past event, or null when there is nothing worth saying yet. */
export function describeBuzz(buzz: EventBuzz | null | undefined): string | null {
  if (!buzz) return null;
  const n = buzz.nearby_visitors;
  const days = BUZZ_WINDOW_HOURS / 24;
  if (n === 0) return buzz.window_open ? null : `No nearby website visitors in the ${days} days after`;
  const places = (buzz.places || []).map((p) => `${p.place} ${p.visitors}`).join(", ");
  const head = `${n} nearby website visitor${n === 1 ? "" : "s"} ${buzz.window_open ? "so far" : `in the ${days} days after`}`;
  return places ? `${head} · ${places}` : head;
}
