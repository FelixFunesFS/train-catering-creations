// Two jobs, both admin-only:
// { invoice_id }: closes open Stripe checkout pages after an admin changes prices, so a stale amount can't be paid.
// { sweep: true }: tidies payments started over an hour ago that Stripe says expired unpaid (rules in _shared/checkoutSweep.ts).
// Neither touches in-flight ACH or completed payments.
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { verifyAdminAuth, isInternalRequest } from "../_shared/security.ts";
import { flagDeclineOnce, getDeclineFromSession } from "../_shared/declineTranslator.ts";
import { sweepAction, SWEEP_ALERT_MAX_AGE_HOURS, SWEEP_MIN_AGE_MINUTES, SWEEP_REASON_DUPLICATE, SWEEP_REASON_EXPIRED } from "../_shared/checkoutSweep.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const VOID_REASON = "Voided: invoice revised by admin";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    if (!isInternalRequest(req)) {
      const auth = await verifyAdminAuth(req);
      if (!auth.isAdmin) return json({ error: "Unauthorized" }, 401);
    }
    const body = await req.json().catch(() => ({}));
    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    if (body?.sweep === true) return json(await sweep(supabase));

    const invoiceId = body?.invoice_id;
    if (typeof invoiceId !== "string" || !UUID.test(invoiceId)) return json({ error: "invoice_id or sweep required" }, 400);

    const { data: pending } = await supabase
      .from("payment_transactions")
      .select("id, stripe_session_id")
      .eq("invoice_id", invoiceId)
      .eq("status", "pending")
      .eq("payment_method", "stripe")
      .not("stripe_session_id", "is", null);
    if (!pending?.length) return json({ voided: 0, skipped: 0 });

    const key = Deno.env.get("STRIPE_SECRET_KEY");
    if (!key) return json({ error: "Stripe not configured" }, 500);
    const stripe = new Stripe(key, { apiVersion: "2023-10-16" });

    let voided = 0, skipped = 0;
    for (const tx of pending) {
      try {
        const s = await stripe.checkout.sessions.retrieve(tx.stripe_session_id!, { expand: ["payment_intent"] });
        const pi = s.payment_intent as Stripe.PaymentIntent | null;
        // Money already moving (ACH in flight) or session finished: leave it alone.
        if (s.status !== "open" || (pi && ["processing", "succeeded", "requires_capture"].includes(pi.status))) { skipped++; continue; }
        // Mark first so the resulting checkout.session.expired webhook knows it was intentional.
        await supabase.from("payment_transactions")
          .update({ status: "voided", failed_reason: VOID_REASON, processed_at: new Date().toISOString() })
          .eq("id", tx.id).eq("status", "pending");
        await stripe.checkout.sessions.expire(tx.stripe_session_id!);
        voided++;
      } catch (err) {
        console.log("[EXPIRE-STALE] could not expire", tx.stripe_session_id, err instanceof Error ? err.message : String(err));
        skipped++;
      }
    }

    if (voided > 0) {
      const { data: inv } = await supabase.from("invoices").select("quote_request_id").eq("id", invoiceId).maybeSingle();
      if (inv?.quote_request_id) {
        await supabase.from("quote_request_history").insert({
          quote_request_id: inv.quote_request_id,
          field_name: "payment_link",
          old_value: `${voided} open payment page(s)`,
          new_value: "closed",
          changed_by: "system",
          change_reason: "Prices changed; customer must reopen payment to see the new amount",
        });
      }
    }
    return json({ voided, skipped });
  } catch (err) {
    console.error("[EXPIRE-STALE]", err);
    return json({ error: "Internal error" }, 500);
  }
});

// deno-lint-ignore no-explicit-any
async function sweep(supabase: any): Promise<{ closed: number; declined: number; left: number }> {
  const out = { closed: 0, declined: 0, left: 0 };
  const cutoff = new Date(Date.now() - SWEEP_MIN_AGE_MINUTES * 60_000).toISOString();
  const { data: rows } = await supabase
    .from("payment_transactions")
    .select("id, invoice_id, stripe_session_id, created_at")
    .eq("status", "pending")
    .eq("payment_method", "stripe")
    .is("bank_processing_at", null)
    .not("stripe_session_id", "is", null)
    .lt("created_at", cutoff)
    .order("created_at")
    .limit(50);
  if (!rows?.length) return out;

  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) throw new Error("Stripe not configured");
  const stripe = new Stripe(key, { apiVersion: "2023-10-16" });
  const now = new Date().toISOString();

  for (const tx of rows) {
    try {
      const s = await stripe.checkout.sessions.retrieve(tx.stripe_session_id, { expand: ["payment_intent"] });
      const pi = s.payment_intent as Stripe.PaymentIntent | null;
      const decline = pi?.last_payment_error ? await getDeclineFromSession(stripe, tx.stripe_session_id) : null;

      let paidInFull = false;
      if (tx.invoice_id) {
        const [{ data: inv }, { data: paid }] = await Promise.all([
          supabase.from("invoices").select("total_amount").eq("id", tx.invoice_id).maybeSingle(),
          supabase.from("payment_transactions").select("amount").eq("invoice_id", tx.invoice_id).in("status", ["completed", "succeeded"]),
        ]);
        const sum = (paid || []).reduce((n: number, p: { amount: number }) => n + p.amount, 0);
        paidInFull = !!inv && inv.total_amount > 0 && sum >= inv.total_amount;
      }

      const ageMinutes = (Date.now() - new Date(tx.created_at).getTime()) / 60_000;
      const action = sweepAction({ ageMinutes, sessionStatus: s.status, intentStatus: pi?.status, hasDecline: !!decline, invoicePaidInFull: paidInFull });

      if (action === "leave") { out.left++; continue; }
      if (action === "mark_declined" && decline) {
        // Fresh declines alert the caterer once; old ones are only recorded.
        if (ageMinutes <= SWEEP_ALERT_MAX_AGE_HOURS * 60) await flagDeclineOnce(supabase, { id: tx.id }, decline);
        await supabase.from("payment_transactions")
          .update({ status: "failed", failed_reason: decline.adminReason, processed_at: now })
          .eq("id", tx.id).eq("status", "pending");
        out.declined++;
        continue;
      }
      await supabase.from("payment_transactions")
        .update({ status: "voided", failed_reason: action === "void_duplicate" ? SWEEP_REASON_DUPLICATE : SWEEP_REASON_EXPIRED, processed_at: now })
        .eq("id", tx.id).eq("status", "pending");
      out.closed++;
    } catch (err) {
      console.log("[EXPIRE-STALE] sweep skipped", tx.id, err instanceof Error ? err.message : String(err));
      out.left++;
    }
  }
  return out;
}
