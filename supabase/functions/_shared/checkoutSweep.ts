/**
 * What to do with an online payment that was started but never finished.
 * Pure: used by expire-stale-checkout-sessions (sweep) and bun tests.
 * Stripe's answer decides; a row is never closed while money could still arrive.
 */

/** A payment page lives 60 minutes; wait a little longer before judging it. */
export const SWEEP_MIN_AGE_MINUTES = 65;
/** Older declines are recorded quietly; only fresh ones alert the caterer. */
export const SWEEP_ALERT_MAX_AGE_HOURS = 48;

export const SWEEP_REASON_EXPIRED = "Voided: payment page expired, no payment made";
export const SWEEP_REASON_DUPLICATE = "Voided: duplicate attempt, invoice already paid in full";

export type SweepAction = "leave" | "void_expired" | "void_duplicate" | "mark_declined";

export interface SweepInput {
  ageMinutes: number;
  /** Stripe checkout session status: open, complete or expired. */
  sessionStatus: string | null | undefined;
  /** Stripe payment intent status, when the customer got as far as paying. */
  intentStatus?: string | null;
  hasDecline: boolean;
  invoicePaidInFull: boolean;
}

const MONEY_MOVING = ["processing", "succeeded", "requires_capture"];

export function sweepAction(i: SweepInput): SweepAction {
  if (i.ageMinutes < SWEEP_MIN_AGE_MINUTES) return "leave";
  if (i.intentStatus && MONEY_MOVING.includes(i.intentStatus)) return "leave";
  if (i.sessionStatus !== "expired") return "leave";
  if (i.hasDecline) return "mark_declined";
  return i.invoicePaidInFull ? "void_duplicate" : "void_expired";
}
