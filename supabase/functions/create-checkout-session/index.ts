import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createErrorResponse, verifyInvoiceAccess } from "../_shared/security.ts";
import { flagDeclineOnce, getDeclineFromSession } from "../_shared/declineTranslator.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const logStep = (step: string, details?: any) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[CREATE-CHECKOUT] ${step}${detailsStr}`);
};

interface CheckoutRequest {
  invoice_id: string;
  access_token: string; // Required for customer authentication
  payment_type: 'full' | 'deposit' | 'milestone';
  amount?: number;
  milestone_id?: string;
  success_url?: string;
  cancel_url?: string;
  ui_mode?: 'embedded'; // Optional: renders embedded checkout form
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    logStep("Received checkout request");

    const {
      invoice_id,
      access_token,
      payment_type,
      amount: customAmount,
      milestone_id,
      ui_mode
    }: CheckoutRequest = await req.json();

    logStep("Request data", { invoice_id, payment_type, milestone_id, ui_mode, hasToken: !!access_token });

    // SECURITY: Verify invoice access using customer access token
    if (!access_token) {
      logStep("Missing access token");
      return new Response(
        JSON.stringify({ error: "Access token is required", code: "UNAUTHORIZED" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const hasAccess = await verifyInvoiceAccess(invoice_id, access_token);
    if (!hasAccess) {
      logStep("Invalid access token for invoice");
      return new Response(
        JSON.stringify({ error: "Invalid or expired access token", code: "UNAUTHORIZED" }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    logStep("Invoice access verified");

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const siteUrl = Deno.env.get("SITE_URL") || Deno.env.get("FRONTEND_URL");

    if (!stripeKey) throw new Error("Payment service not configured");
    if (!supabaseUrl || !supabaseServiceKey) throw new Error("Service configuration error");

    const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    logStep("Fetching invoice");
    const { data: invoice, error: invoiceError } = await supabase
      .from("invoices")
      .select(`
        id,
        total_amount,
        customer_access_token,
        quote_request_id,
        quote_requests (
          id,
          contact_name,
          email,
          event_name,
          event_date
        )
      `)
      .eq("id", invoice_id)
      .single();

    if (invoiceError || !invoice) {
      logStep("Invoice not found");
      throw new Error("Invoice not found");
    }

    // Query completed transactions for ALL payment types (not just deposit)
    const { data: completedTx } = await supabase
      .from("payment_transactions")
      .select("amount")
      .eq("invoice_id", invoice_id)
      .eq("status", "completed");

    const totalAlreadyPaid = completedTx?.reduce((sum, t) => sum + (t.amount || 0), 0) || 0;
    const balanceRemaining = Math.max(0, invoice.total_amount - totalAlreadyPaid);

    let paymentAmount: number;

    if (customAmount) {
      // Explicit amount from client (custom payments, or customer-facing full pay)
      // Never charge more than the CURRENT balance (protects old tabs/links after a price change)
      if (!Number.isInteger(customAmount) || customAmount < 50 || customAmount > balanceRemaining) {
        logStep("Rejected custom amount vs current balance", { customAmount, balanceRemaining });
        return new Response(
          JSON.stringify({
            code: 'AMOUNT_OUT_OF_DATE',
            balance_remaining: balanceRemaining,
            error: 'This payment amount no longer matches your current balance. Please refresh the page and try again.',
          }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      paymentAmount = customAmount;
    } else if (payment_type === 'full') {
      // Server-calculated remaining balance
      paymentAmount = balanceRemaining;
    } else if (payment_type === 'deposit') {
      // Waterfall milestone logic (uses same totalAlreadyPaid, no duplicate query)
      const { data: milestones } = await supabase
        .from("payment_milestones")
        .select("amount_cents, due_date")
        .eq("invoice_id", invoice_id)
        .order("due_date", { ascending: true });

      if (milestones && milestones.length > 0) {
        let cumulative = 0;
        let depositRemaining = 0;
        for (const m of milestones) {
          cumulative += m.amount_cents;
          if (totalAlreadyPaid >= cumulative) continue;
          depositRemaining = cumulative - totalAlreadyPaid;
          break;
        }
        paymentAmount = Math.max(0, depositRemaining);
      } else {
        paymentAmount = Math.max(0, Math.round(invoice.total_amount * 0.5) - totalAlreadyPaid);
      }

      if (paymentAmount <= 0) {
        logStep("Deposit already satisfied", { totalAlreadyPaid, balanceRemaining });
        return new Response(
          JSON.stringify({
            error: balanceRemaining > 0
              ? "Your deposit is already paid. Please use 'Pay Next Milestone' or 'Pay Full Balance' to continue."
              : "This invoice is fully paid. No further payment is needed.",
            code: "DEPOSIT_SATISFIED",
            balance_remaining: balanceRemaining,
            total_already_paid: totalAlreadyPaid,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    } else if (payment_type === 'milestone' && milestone_id) {
      const { data: milestone } = await supabase
        .from("payment_milestones")
        .select("amount_cents")
        .eq("id", milestone_id)
        .eq("invoice_id", invoice_id)
        .single();

      paymentAmount = milestone ? milestone.amount_cents : balanceRemaining;
    } else {
      paymentAmount = balanceRemaining;
    }

    logStep("Payment amount calculated", { paymentAmount, payment_type });

    const quoteReq: any = Array.isArray(invoice.quote_requests) ? invoice.quote_requests[0] : invoice.quote_requests;
    const customerEmail = quoteReq?.email;
    const customerName = quoteReq?.contact_name;

    let stripeCustomerId: string | undefined;

    const { data: existingCustomer } = await supabase
      .from("customers")
      .select("stripe_customer_id")
      .eq("email", customerEmail)
      .single();

    if (existingCustomer?.stripe_customer_id) {
      stripeCustomerId = existingCustomer.stripe_customer_id;
      logStep("Using existing Stripe customer");
    } else {
      const stripeCustomer = await stripe.customers.create({
        email: customerEmail,
        name: customerName,
        metadata: { quote_request_id: invoice.quote_request_id }
      });

      stripeCustomerId = stripeCustomer.id;
      logStep("Created new Stripe customer");

      await supabase.from("customers").upsert({
        email: customerEmail,
        name: customerName,
        stripe_customer_id: stripeCustomerId,
        quote_request_id: invoice.quote_request_id
      });
    }

    const defaultSuccessUrl = `${siteUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}&token=${invoice.customer_access_token}&type=${payment_type}`;
    const defaultCancelUrl = `${siteUrl}/payment-canceled?session_id={CHECKOUT_SESSION_ID}&token=${invoice.customer_access_token}&type=${payment_type}`;
    const returnUrl = `${siteUrl}/payment-success?session_id={CHECKOUT_SESSION_ID}&token=${invoice.customer_access_token}&type=${payment_type}`;

    const isEmbedded = ui_mode === 'embedded';

    const sessionParams: Record<string, unknown> = {
      customer: stripeCustomerId,
      // Abandoned checkouts expire after 1 hour; webhook marks the pending row expired.
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      payment_method_types: ["card", "us_bank_account"],
      payment_method_options: {
        us_bank_account: {
          verification_method: "automatic",
        },
      },
      line_items: [{
        price_data: {
          currency: "usd",
          product_data: {
            name: `${quoteReq?.event_name || 'Catering Event'} - ${
              payment_type === 'full' ? 'Full Balance Payment'
              : payment_type === 'deposit' ? 'Deposit'
              : (payment_type as string) === 'custom' ? 'Partial Payment'
              : 'Payment'
            }`,
            description: `Event Date: ${quoteReq?.event_date || 'TBD'}`,
          },
          unit_amount: paymentAmount,
        },
        quantity: 1,
      }],
      mode: "payment",
      metadata: {
        invoice_id,
        payment_type,
        milestone_id: milestone_id || '',
        quote_request_id: invoice.quote_request_id
      },
    };

    if (isEmbedded) {
      sessionParams.ui_mode = 'embedded';
      sessionParams.return_url = returnUrl;
    } else {
      // Return addresses are always this site's own pages, never taken from the request
      sessionParams.success_url = defaultSuccessUrl;
      sessionParams.cancel_url = defaultCancelUrl;
    }

    // GUARD: never start a second checkout while a prior one is still
    // processing (ACH takes 3-5 business days) or has already succeeded.
    // Previously these were blindly voided, allowing double payments.
    {
      const { data: inFlight } = await supabase
        .from('payment_transactions')
        .select('id, stripe_session_id, amount, created_at')
        .eq('invoice_id', invoice_id)
        .eq('status', 'pending')
        .eq('payment_method', 'stripe');
      for (const tx of inFlight || []) {
        if (!tx.stripe_session_id) continue;
        try {
          const prior = await stripe.checkout.sessions.retrieve(tx.stripe_session_id, { expand: ['payment_intent'] });
          const pi: any = prior.payment_intent;
          const piStatus = pi && typeof pi === 'object' ? pi.status : null;
          if (prior.payment_status === 'paid' || piStatus === 'processing' || piStatus === 'succeeded') {
            logStep("Blocked checkout: prior payment in flight", { sessionId: tx.stripe_session_id, piStatus });
            // Record it so Billing and the customer page show the bank notice (covers a missed webhook).
            if (piStatus === 'processing') {
              await supabase.from('payment_transactions')
                .update({ bank_processing_at: new Date().toISOString() })
                .eq('id', tx.id).is('bank_processing_at', null);
            }
            const dollars = (tx.amount / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
            const started = new Date(tx.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
            return new Response(
              JSON.stringify({
                code: 'PAYMENT_PROCESSING',
                amount: tx.amount,
                created_at: tx.created_at,
                error: `A bank payment of ${dollars} started on ${started} is still processing. It usually clears in 3-5 business days, so no further action is needed. Questions? Call (843) 970-0265.`,
              }),
              { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
            );
          }
        } catch (err) {
          logStep("Could not inspect prior session (non-fatal)", { error: err instanceof Error ? err.message : String(err) });
        }
      }
    }

    const session = await stripe.checkout.sessions.create(sessionParams as any);

    logStep("Stripe session created", { sessionId: session.id, isEmbedded });

    // Inspect existing pending Stripe transactions to see if any of them
    // actually had a real bank decline. If so, mark them 'failed' with the
    // real reason so admins and customers can see WHY (not just "superseded").
    const { data: pendingTxs } = await supabase
      .from('payment_transactions')
      .select('id, stripe_session_id')
      .eq('invoice_id', invoice_id)
      .eq('status', 'pending')
      .eq('payment_method', 'stripe');

    if (pendingTxs && pendingTxs.length > 0) {
      for (const tx of pendingTxs) {
        if (!tx.stripe_session_id || tx.stripe_session_id === session.id) continue;

        let failedReason = 'Superseded by new checkout session';
        let newStatus: 'voided' | 'failed' = 'voided';

        try {
          const decline = await getDeclineFromSession(stripe, tx.stripe_session_id);
          if (decline) {
            failedReason = decline.adminReason;
            newStatus = 'failed';
            await flagDeclineOnce(supabase, { id: tx.id }, decline);
            logStep("Detected real decline on superseded session", {
              sessionId: tx.stripe_session_id,
              code: decline.declineCode,
            });
          }
        } catch (err) {
          logStep("Failed to inspect prior session (non-fatal)", {
            sessionId: tx.stripe_session_id,
            error: err instanceof Error ? err.message : String(err),
          });
        }

        // Close the old Stripe page so a stale amount can no longer be paid
        if (newStatus === 'voided') {
          try {
            const prior = await stripe.checkout.sessions.retrieve(tx.stripe_session_id);
            if (prior.status === 'open') await stripe.checkout.sessions.expire(tx.stripe_session_id);
          } catch (err) {
            logStep("Could not expire superseded session (non-fatal)", { error: err instanceof Error ? err.message : String(err) });
          }
        }

        await supabase
          .from('payment_transactions')
          .update({
            status: newStatus,
            failed_reason: failedReason,
            processed_at: new Date().toISOString(),
          })
          .eq('id', tx.id);
      }
    }

    logStep("Reconciled previous pending transactions for invoice", { invoice_id, count: pendingTxs?.length || 0 });

    await supabase.from("payment_transactions").insert({
      invoice_id,
      amount: paymentAmount,
      payment_type,
      payment_method: "stripe",
      customer_email: customerEmail,
      status: "pending",
      stripe_session_id: session.id,
      description: `${payment_type} payment for ${quoteReq?.event_name}`
    });

    const responseData = isEmbedded
      ? { clientSecret: session.client_secret, sessionId: session.id }
      : { url: session.url, sessionId: session.id };

    return new Response(
      JSON.stringify(responseData),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      }
    );
  } catch (error) {
    return createErrorResponse(error, 'create-checkout-session', corsHeaders);
  }
};

serve(handler);