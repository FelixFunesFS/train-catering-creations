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

/** Team/install links and installed-app usage are not public website traffic. */
export function isPwaVisit(path: string, standalone = false): boolean {
  return standalone || new RegExp(PWA_PATH_PATTERN, "i").test(path);
}

/** Customer pages reached from an estimate link: these are customers, not new website visitors. */
export function isCustomerOrTeamPath(path: string): boolean {
  return new RegExp(NOT_COUNTED_PATH_PATTERN, "i").test(path);
}

/** Team and installed-app screens. Shared with the database visit reports, so keep it valid POSIX regex. */
export const PWA_PATH_PATTERN = "^/(admin|staff|install)([/?#]|$)";
/** Every path that is never a new website visitor: team screens plus customer estimate and payment pages. */
export const NOT_COUNTED_PATH_PATTERN = `${PWA_PATH_PATTERN}|^/(estimate|approve|payment)`;
/** Referrers that mean the visit came from the Lovable editor or a preview link, not a real visitor. */
export const EDITOR_REFERRER_PATTERN = "lovable\\.dev|lovableproject\\.com|id-preview--";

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

/** A town reads "near Charleston"; a time-zone area from `describePlace` reads "in the Eastern time zone". */
const nearOrIn = (place: string) => (place.startsWith("the ") ? `in ${place}` : `near ${place}`);

export function visitMessage(v: { place: string | null; path: string; device: string; source: string | null; sessionId: string }): PushMessage {
  const who = v.place ? `Someone ${nearOrIn(v.place)}` : "Someone (location unavailable)";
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

/** The admin page for one event; the events list when the event is unknown. */
export function eventUrl(quoteId: string | null | undefined): string {
  return quoteId ? `/admin/event/${quoteId}` : "/admin?view=events";
}

export const ALERT_HOME_URL = "/admin";

/**
 * Where a tapped alert opens: the screen it is about, or the admin home for an
 * admin who switched the event link off. Anything outside the admin or staff
 * area also falls back to the home screen.
 */
export function alertDestination(url: unknown, openDetails: boolean): string {
  if (!openDetails) return ALERT_HOME_URL;
  return typeof url === "string" && /^\/(admin|staff)([/?]|$)/.test(url) ? url : ALERT_HOME_URL;
}

const ADMIN_PATH = /^\/(admin|staff)([/?]|$)/;
export const ALERT_DETAILS_PATH = "/admin/alert";

/**
 * The screen a tapped alert opens: the alert's own wording, with a link to the
 * event only when it is about one. `link` is the result of `alertDestination`.
 */
export function alertDetailsUrl(a: { title: unknown; body: unknown; link: string; sentAt: string }): string {
  const p = new URLSearchParams();
  p.set("t", String(a.title ?? "").slice(0, 200));
  p.set("b", String(a.body ?? "").slice(0, 500));
  p.set("at", a.sentAt);
  if (a.link !== ALERT_HOME_URL && a.link !== ALERT_DETAILS_PATH) p.set("to", a.link);
  return `${ALERT_DETAILS_PATH}?${p.toString()}`;
}

/** Reads that screen's address back; a link outside the admin or staff area is dropped. */
export function readAlertDetails(search: string): { title: string; body: string; sentAt: string | null; link: string | null } {
  const p = new URLSearchParams(search);
  const to = p.get("to");
  const at = p.get("at");
  return {
    title: (p.get("t") ?? "").slice(0, 200),
    body: (p.get("b") ?? "").slice(0, 500),
    sentAt: at && !Number.isNaN(Date.parse(at)) ? at : null,
    link: to && ADMIN_PATH.test(to) && !to.startsWith(ALERT_DETAILS_PATH) ? to : null,
  };
}

/** "2027-05-22" as "May 22", read as a calendar date with no timezone shift. */
export function shortEventDate(date: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date ?? "");
  if (!m) return "";
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][Number(m[2]) - 1];
  return month ? `${month} ${Number(m[3])}` : "";
}

/** A new request, readable in full on the lock screen. */
export function quoteRequestMessage(q: { id: string; contactName: string; eventName: string | null; guestCount: number | null; eventDate: string | null; location: string | null }): PushMessage {
  const guests = q.guestCount ? `: ${q.guestCount} guests` : "";
  const parts = [q.contactName, q.eventName, shortEventDate(q.eventDate), q.location].filter(Boolean);
  return {
    title: `New catering request${guests}`,
    body: parts.join(" · "),
    tag: `quote-${q.id}`,
    url: eventUrl(q.id),
  };
}

export function estimateOpenedMessage(e: { contactName: string | null; eventName: string | null; place: string | null; invoiceId: string; quoteId?: string | null }): PushMessage {
  const who = e.contactName || "A customer";
  const what = e.eventName ? `the estimate for ${e.eventName}` : "their estimate";
  return {
    title: "Estimate opened",
    body: `${who} is looking at ${what}${e.place ? ` (${nearOrIn(e.place)})` : ""}`,
    tag: `estimate-${e.invoiceId}`,
    url: eventUrl(e.quoteId),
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
