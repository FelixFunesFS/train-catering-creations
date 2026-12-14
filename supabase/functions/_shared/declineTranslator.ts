/**
 * Reads a decline from Stripe and records it. Customer wording lives in
 * declineMessages.ts (pure); this file adds the Stripe and database calls.
 */

import Stripe from "https://esm.sh/stripe@14.21.0";
import { translateDeclineCode, type DeclineDetails } from "./declineMessages.ts";
import { internalHeaders } from "./security.ts";

export { translateDeclineCode, issuerReference, DECLINE_DISCLAIMER } from "./declineMessages.ts";
export type { DeclineDetails, ReferenceFact } from "./declineMessages.ts";

/**
 * Records a decline on a payment row and emails the caterer, once per row:
 * only the first caller finds the reason still empty, so the customer's
 * result page, a retry and the expiry webhook cannot each send an alert.
 */
// deno-lint-ignore no-explicit-any
export async function flagDeclineOnce(supabase: any, where: { id?: string; sessionId?: string }, decline: DeclineDetails): Promise<boolean> {
  if (!where.id && !where.sessionId) return false;
  let q = supabase.from("payment_transactions").update({ failed_reason: decline.adminReason }).eq("status", "pending").is("failed_reason", null);
  q = where.id ? q.eq("id", where.id) : q.eq("stripe_session_id", where.sessionId);
  const { data, error } = await q.select("invoice_id, amount").maybeSingle();
  if (error || !data?.invoice_id) return false;
  try {
    await supabase.functions.invoke("send-admin-notification", {
      headers: internalHeaders(),
      body: {
        invoiceId: data.invoice_id,
        notificationType: "payment_failed",
        metadata: { amount: data.amount, reason: decline.adminReason, declineCode: decline.declineCode, zipMismatch: decline.zipMismatch },
      },
    });
  } catch (err) {
    console.error("[declineTranslator] Admin alert failed (non-critical)", err);
  }
  return true;
}

/**
 * Inspects a Stripe Checkout Session's payment intent to extract a decline reason.
 * Returns null if the session has no failed payment attempt.
 */
export async function getDeclineFromSession(
  stripe: Stripe,
  sessionId: string
): Promise<DeclineDetails | null> {
  try {
    const session = await stripe.checkout.sessions.retrieve(sessionId);

    if (!session.payment_intent) return null;

    const paymentIntent = await stripe.paymentIntents.retrieve(
      session.payment_intent as string
    );

    const lastError = paymentIntent.last_payment_error;
    if (!lastError) return null;

    const declineCode = lastError.decline_code || lastError.code || null;
    const message = lastError.message || null;

    // Detect ZIP failure from payment method checks
    let zipMismatch = false;
    const pm = lastError.payment_method as Stripe.PaymentMethod | undefined;
    if (pm?.card?.checks?.address_postal_code_check === "fail") {
      zipMismatch = true;
    }

    return translateDeclineCode(declineCode, message, zipMismatch);
  } catch (err) {
    console.error("[declineTranslator] Failed to retrieve session", err);
    return null;
  }
}
