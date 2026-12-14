import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createErrorResponse, verifyInvoiceAccess } from "../_shared/security.ts";
import { DECLINE_DISCLAIMER, flagDeclineOnce, getDeclineFromSession, issuerReference, translateDeclineCode } from "../_shared/declineTranslator.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const logStep = (step: string, details?: any) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : "";
  console.log(`[GET-PAYMENT-FAILURE] ${step}${detailsStr}`);
};

interface RequestBody {
  session_id?: string;
  invoice_id?: string;
  access_token?: string;
}

serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { session_id, invoice_id, access_token }: RequestBody = await req.json();

    if (!access_token) {
      return new Response(
        JSON.stringify({ error: "Access token required", code: "UNAUTHORIZED" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");

    if (!supabaseUrl || !serviceKey || !stripeKey) {
      throw new Error("Service not configured");
    }

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false },
    });
    const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });

    // Resolve invoice from session_id if invoice_id not provided
    let resolvedInvoiceId = invoice_id;
    if (session_id) {
      // A payment page is only ever read for the invoice it was opened for
      const { data: tx } = await supabase
        .from("payment_transactions")
        .select("invoice_id")
        .eq("stripe_session_id", session_id)
        .maybeSingle();
      if (!tx?.invoice_id || (invoice_id && tx.invoice_id !== invoice_id)) {
        return new Response(
          JSON.stringify({ error: "Could not locate invoice", code: "NOT_FOUND" }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      resolvedInvoiceId = tx.invoice_id;
    }

    if (!resolvedInvoiceId) {
      return new Response(
        JSON.stringify({ error: "Could not locate invoice", code: "NOT_FOUND" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // SECURITY: customer must hold a valid invoice access token
    const hasAccess = await verifyInvoiceAccess(resolvedInvoiceId, access_token);
    if (!hasAccess) {
      logStep("Access denied for invoice", { resolvedInvoiceId });
      return new Response(
        JSON.stringify({ error: "Invalid or expired access token", code: "UNAUTHORIZED" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Strategy:
    // 1. If we have a session_id, ask Stripe directly for fresh decline data.
    // 2. Otherwise, fall back to the most recent failed/voided tx on this invoice.
    let decline = null;
    let attemptedAmount: number | null = null;

    if (session_id) {
      decline = await getDeclineFromSession(stripe, session_id);
      const { data: attempt } = await supabase
        .from("payment_transactions")
        .select("amount, failed_reason")
        .eq("stripe_session_id", session_id)
        .eq("invoice_id", resolvedInvoiceId)
        .maybeSingle();
      attemptedAmount = attempt?.amount ?? null;
      // Stripe can stop returning the decline code for an older attempt; fall back to the one recorded at the time
      if (!decline?.declineCode) {
        const recorded = attempt?.failed_reason?.match(/Card declined:\s*([a-z_]+)/i)?.[1];
        if (recorded) decline = translateDeclineCode(recorded, null, decline?.zipMismatch ?? false);
      }
      // First sighting of this decline: let the caterer know right away
      if (decline) await flagDeclineOnce(supabase, { sessionId: session_id }, decline);
    }

    if (!decline) {
      const { data: lastFailed } = await supabase
        .from("payment_transactions")
        .select("status, failed_reason, stripe_session_id, updated_at, amount")
        .eq("invoice_id", resolvedInvoiceId)
        .in("status", ["failed", "voided"])
        .order("updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (lastFailed?.stripe_session_id) {
        decline = await getDeclineFromSession(stripe, lastFailed.stripe_session_id);
      }
      if (attemptedAmount === null) attemptedAmount = lastFailed?.amount ?? null;

      // If still nothing but we have a stored reason, surface a generic translation
      if (!decline && lastFailed?.failed_reason) {
        // Try to extract a Stripe code from the stored admin reason
        const match = lastFailed.failed_reason.match(/Card declined:\s*([a-z_]+)/i);
        const extractedCode = match ? match[1] : null;
        decline = translateDeclineCode(extractedCode, lastFailed.failed_reason);
      }
    }

    if (!decline) {
      // No decline found = customer probably abandoned the page
      return new Response(
        JSON.stringify({
          customerHeadline: "Payment was canceled",
          customerExplanation:
            "You closed the checkout page before completing the payment. No charge was made to your account.",
          customerActions: [
            "When you're ready, you are welcome to return to your estimate and try again.",
            "We're glad to help however we can: (843) 970-0265 or soultrainseatery@gmail.com.",
          ],
          declineCode: null,
          zipMismatch: false,
          issuerReference: [],
          disclaimer: null,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Facts the customer can pass on if they choose to contact their card issuer
    let reference: { label: string; value: string }[] = [];
    if (decline.suggestIssuer) {
      const { data: inv } = await supabase
        .from("invoices")
        .select("quote_requests!invoices_quote_request_id_fkey(event_name)")
        .eq("id", resolvedInvoiceId)
        .maybeSingle();
      // deno-lint-ignore no-explicit-any
      const eventName = (inv as any)?.quote_requests?.event_name ?? null;
      reference = issuerReference(attemptedAmount, eventName);
    }

    return new Response(
      JSON.stringify({
        issuerReference: reference,
        disclaimer: DECLINE_DISCLAIMER,
        customerHeadline: decline.customerHeadline,
        customerExplanation: decline.customerExplanation,
        customerActions: decline.customerActions,
        declineCode: decline.declineCode,
        zipMismatch: decline.zipMismatch,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error) {
    return createErrorResponse(error, "get-payment-failure-reason", corsHeaders);
  }
});
