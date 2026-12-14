import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { flagDeclineOnce, getDeclineFromSession } from "../_shared/declineTranslator.ts";
import { bookingDepositCovered } from '../_shared/bookingConfirmation.ts';
import { internalHeaders as internalCallHeaders } from '../_shared/security.ts';

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, stripe-signature",
};

const logStep = (step: string, details?: any) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[STRIPE-WEBHOOK] ${step}${detailsStr}`);
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    logStep("Webhook received");

    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
    
    if (!stripeKey) {
      throw new Error("STRIPE_SECRET_KEY is not configured");
    }

    // SECURITY: Require webhook secret in production
    if (!webhookSecret) {
      logStep("CRITICAL: STRIPE_WEBHOOK_SECRET not configured - rejecting request");
      return new Response(
        JSON.stringify({ error: "Webhook secret not configured" }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const stripe = new Stripe(stripeKey, { apiVersion: "2023-10-16" });
    const signature = req.headers.get("stripe-signature");
    const body = await req.text();

    // SECURITY: Always verify webhook signature - no dev mode fallback
    if (!signature) {
      logStep("Missing Stripe signature header");
      return new Response(
        JSON.stringify({ error: "Missing signature" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    let event: Stripe.Event;
    try {
      // CRITICAL: Use async version for Deno compatibility
      event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret);
      logStep("Webhook signature verified");
    } catch (err) {
      logStep("Webhook signature verification failed", { error: err instanceof Error ? err.message : String(err) });
      return new Response(JSON.stringify({ error: "Invalid signature" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      });
    }

    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } }
    );

    logStep("Event type", { type: event.type });

    // Handle successful checkout session
    // ACH/bank payments arrive later via async_payment_succeeded — treat it
    // exactly like a normal success (revives voided/superseded rows too).
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      const session = event.data.object as Stripe.Checkout.Session;
      
      logStep("Checkout session completed", { 
        sessionId: session.id,
        paymentStatus: session.payment_status,
        metadata: session.metadata 
      });

      // Idempotency: skip if this session was already recorded as completed
      const { data: existingTx } = await supabaseClient
        .from('payment_transactions')
        .select('status')
        .eq('stripe_session_id', session.id)
        .maybeSingle();
      const alreadyProcessed = existingTx?.status === 'completed';
      if (alreadyProcessed) logStep("Session already processed, skipping", { sessionId: session.id });

      // A bank (ACH) debit was submitted and is clearing: the only case that is a "bank payment in progress".
      if (event.type === "checkout.session.completed" && session.payment_status === "unpaid" && !alreadyProcessed) {
        const { error: bankErr } = await supabaseClient
          .from('payment_transactions')
          .update({
            bank_processing_at: new Date().toISOString(),
            stripe_payment_intent_id: (session.payment_intent as string) ?? null,
          })
          .eq('stripe_session_id', session.id)
          .eq('status', 'pending');
        logStep(bankErr ? "Error marking bank payment as clearing" : "Bank payment marked as clearing", { sessionId: session.id });
      }

      if (session.payment_status === "paid" && !alreadyProcessed) {
        const { invoice_id, milestone_id, quote_request_id } = session.metadata || {};

        // Update payment transaction
        const { error: txUpdateError } = await supabaseClient
          .from('payment_transactions')
          .update({
            status: 'completed',
            failed_reason: null, // an earlier decline on this same checkout was overcome
            processed_at: new Date().toISOString(),
            stripe_payment_intent_id: session.payment_intent as string
          })
          .eq('stripe_session_id', session.id);

        if (txUpdateError) {
          logStep("Error updating transaction", { error: txUpdateError.message });
        } else {
          logStep("Transaction updated to completed");
        }

        // Update milestone - either by explicit ID or auto-match by amount
        const payment_type = session.metadata?.payment_type;
        let actualMilestoneId = milestone_id;
        
        // Skip milestone auto-matching for custom amounts — they update balance only
        if (payment_type !== 'custom') {
          if (!actualMilestoneId && invoice_id && session.amount_total) {
            // Auto-match: find the first pending milestone with matching amount
            const { data: milestones } = await supabaseClient
              .from('payment_milestones')
              .select('id, amount_cents, milestone_type')
              .eq('invoice_id', invoice_id)
              .eq('status', 'pending')
              .order('due_date', { ascending: true, nullsFirst: false });
            
            if (milestones && milestones.length > 0) {
              // Try exact match first
              const exactMatch = milestones.find(m => m.amount_cents === session.amount_total);
              if (exactMatch) {
                actualMilestoneId = exactMatch.id;
                logStep("Auto-matched milestone by exact amount", { 
                  milestoneId: actualMilestoneId, 
                  amount: session.amount_total,
                  type: exactMatch.milestone_type 
                });
              } else {
                // Do NOT fall back to first pending milestone -- prevents marking wrong milestones as paid
                logStep("No exact milestone match, skipping direct marking", { 
                  paymentAmount: session.amount_total,
                  pendingMilestones: milestones.map(m => ({ id: m.id, amount: m.amount_cents }))
                });
              }
            }
          }
        } else {
          logStep("Custom payment — skipping milestone auto-match", { amount: session.amount_total });
        }
        
        if (actualMilestoneId) {
          const { error: milestoneError } = await supabaseClient
            .from('payment_milestones')
            .update({ status: 'paid' })
            .eq('id', actualMilestoneId);

          if (milestoneError) {
            logStep("Error updating milestone", { error: milestoneError.message });
          } else {
            logStep("Milestone marked as paid", { milestoneId: actualMilestoneId });
          }
        }

        // Check if invoice is fully paid
        if (invoice_id) {
          const { data: invoice } = await supabaseClient
            .from('invoices')
            .select('total_amount')
            .eq('id', invoice_id)
            .single();

          const { data: transactions } = await supabaseClient
            .from('payment_transactions')
            .select('amount')
            .eq('invoice_id', invoice_id)
            .eq('status', 'completed');

          const totalPaid = transactions?.reduce((sum, t) => sum + t.amount, 0) || 0;

          logStep("Payment check", { 
            invoiceTotal: invoice?.total_amount, 
            totalPaid,
            fullyPaid: totalPaid >= (invoice?.total_amount || 0)
          });

          if (invoice && totalPaid > invoice.total_amount) {
            // Paid more than the invoice now totals (e.g. an older checkout page after a price edit)
            const { error: alertErr } = await supabaseClient.functions.invoke('send-admin-notification', {
                headers: internalCallHeaders(),
              body: { invoiceId: invoice_id, notificationType: 'overpayment', metadata: {
                totalPaid, invoiceTotal: invoice.total_amount, overBy: totalPaid - invoice.total_amount, sessionId: session.id,
              } },
            });
            if (alertErr) logStep("Overpayment alert failed (non-fatal)", { error: alertErr.message });
          }

          if (invoice && totalPaid >= invoice.total_amount) {
            // Invoice is fully paid
            const { error: invoiceError } = await supabaseClient
              .from('invoices')
              .update({
                workflow_status: 'paid',
                paid_at: new Date().toISOString()
              })
              .eq('id', invoice_id);

            if (invoiceError) {
              logStep("Error updating invoice to paid", { error: invoiceError.message });
            } else {
              logStep("Invoice marked as paid");
            }

            // Update quote request to confirmed
            if (quote_request_id) {
              await supabaseClient
                .from('quote_requests')
                .update({ 
                  workflow_status: 'confirmed'
                })
                .eq('id', quote_request_id);
              
              logStep("Quote request marked as confirmed");
            }

            // Send admin notification for payment received
            try {
              await supabaseClient.functions.invoke('send-admin-notification', {
                headers: internalCallHeaders(),
                body: {
                  invoiceId: invoice_id,
                  notificationType: 'payment_received',
                  metadata: {
                    amount: session.amount_total,
                    payment_type: 'full',
                    full_payment: true,
                    totalPaid
                  }
                }
              });
              logStep("Admin notification sent");
            } catch (err) {
              logStep("Admin notification failed (non-critical)", { error: err });
            }

            // Send customer payment confirmation email
            try {
              await supabaseClient.functions.invoke('send-customer-portal-email', {
                body: {
                  quote_request_id: quote_request_id,
                  type: 'payment_confirmation',
                  metadata: {
                    amount: session.amount_total,
                    payment_type: 'full',
                    is_full_payment: true,
                    totalPaid
                  }
                }
              });
              logStep("Customer payment confirmation sent");
            } catch (err) {
              logStep("Customer confirmation failed (non-critical)", { error: err });
            }
          } else {
            // Partial payment
            const { error: invoiceError } = await supabaseClient
              .from('invoices')
              .update({
                workflow_status: 'partially_paid'
              })
              .eq('id', invoice_id);

            if (invoiceError) {
              logStep("Error updating invoice", { error: invoiceError.message });
            }

            // Auto-confirm booking once the first step of the plan is covered
            const { data: planSteps } = await supabaseClient
              .from('payment_milestones')
              .select('amount_cents, due_date')
              .eq('invoice_id', invoice_id);
            if (quote_request_id && bookingDepositCovered(totalPaid, invoice?.total_amount || 0, planSteps ?? [])) {
              await supabaseClient
                .from('quote_requests')
                .update({ workflow_status: 'confirmed' })
                .eq('id', quote_request_id)
                .in('workflow_status', ['approved', 'awaiting_payment']);
              logStep("Quote request auto-confirmed on deposit");
            }

            // Send customer deposit confirmation email
            try {
              await supabaseClient.functions.invoke('send-customer-portal-email', {
                body: {
                  quote_request_id: quote_request_id,
                  type: 'payment_confirmation',
                  metadata: {
                    amount: session.amount_total,
                    payment_type: session.metadata?.payment_type || 'deposit',
                    is_full_payment: false,
                    totalPaid
                  }
                }
              });
              logStep("Customer deposit confirmation sent");
            } catch (err) {
              logStep("Customer deposit confirmation failed (non-critical)", { error: err });
            }

            // Send admin notification for deposit/partial payment (non-blocking)
            try {
              await supabaseClient.functions.invoke('send-admin-notification', {
                headers: internalCallHeaders(),
                body: {
                  invoiceId: invoice_id,
                  notificationType: 'payment_received',
                  metadata: {
                    amount: session.amount_total,
                    payment_type: session.metadata?.payment_type || 'deposit',
                    full_payment: false,
                    totalPaid
                  }
                }
              });
              logStep("Admin notification sent for partial payment");
            } catch (err) {
              logStep("Admin notification failed (non-critical)", { error: err });
            }
          }
        }

        // Log to payment history
        if (invoice_id) {
          await supabaseClient
            .from('payment_history')
            .insert({
              invoice_id: invoice_id,
              amount: session.amount_total || 0,
              status: 'completed',
              payment_method: 'stripe',
              stripe_payment_intent_id: session.payment_intent as string
            });

          // Overpayment detection (flag only — never auto-refund)
          const { data: inv } = await supabaseClient
            .from('invoices').select('total_amount').eq('id', invoice_id).maybeSingle();
          const { data: done } = await supabaseClient
            .from('payment_transactions').select('amount')
            .eq('invoice_id', invoice_id).eq('status', 'completed');
          const paid = (done || []).reduce((s: number, t: any) => s + (t.amount ?? 0), 0);
          const total = inv?.total_amount ?? 0;
          if (total > 0 && paid > total) {
            logStep("OVERPAYMENT DETECTED", { invoice_id, paid, total, overBy: paid - total });
          }
        }
      }
    }

    // Handle failed payments (async / delayed payment methods)
    if (event.type === "checkout.session.async_payment_failed") {
      const session = event.data.object as Stripe.Checkout.Session;
      logStep("Async payment failed", { sessionId: session.id });

      const decline = await getDeclineFromSession(stripe, session.id);
      const failedReason = decline?.adminReason || 'Payment failed';

      const { data: tx } = await supabaseClient
        .from('payment_transactions')
        .update({
          status: 'failed',
          failed_reason: failedReason,
          processed_at: new Date().toISOString(),
        })
        .eq('stripe_session_id', session.id)
        .select('invoice_id, amount')
        .maybeSingle();

      // Notify admin
      if (tx?.invoice_id) {
        try {
          await supabaseClient.functions.invoke('send-admin-notification', {
                headers: internalCallHeaders(),
            body: {
              invoiceId: tx.invoice_id,
              notificationType: 'payment_failed',
              metadata: {
                amount: tx.amount,
                reason: failedReason,
                declineCode: decline?.declineCode,
                zipMismatch: decline?.zipMismatch,
              },
            },
          });
          logStep("Admin notified of failed async payment");
        } catch (err) {
          logStep("Admin notification failed (non-critical)", { error: err });
        }
      }
    }

    // Handle expired checkout sessions (card declined, customer abandoned, etc.)
    if (event.type === "checkout.session.expired") {
      const session = event.data.object as Stripe.Checkout.Session;
      logStep("Checkout session expired", { sessionId: session.id });

      // Closed on purpose after an admin price edit: keep it 'voided', send no failure alert.
      const { data: existing } = await supabaseClient
        .from('payment_transactions')
        .select('status')
        .eq('stripe_session_id', session.id)
        .maybeSingle();
      if (existing?.status === 'voided') {
        logStep("Session was voided by admin price change; skipping failure handling");
        return new Response(JSON.stringify({ received: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 200 });
      }

      const decline = await getDeclineFromSession(stripe, session.id);
      const failedReason = decline?.adminReason || 'Checkout session expired - no payment attempted';

      // Alert the caterer about a real bank decline, unless an earlier step already did
      if (decline && await flagDeclineOnce(supabaseClient, { sessionId: session.id }, decline)) {
        logStep("Admin notified of declined payment");
      }

      const { data: tx, error: txUpdateError } = await supabaseClient
        .from('payment_transactions')
        .update({
          status: 'failed',
          failed_reason: failedReason,
          processed_at: new Date().toISOString(),
        })
        .eq('stripe_session_id', session.id)
        .select('invoice_id')
        .maybeSingle();

      if (txUpdateError) {
        logStep("Error updating expired session transaction", { error: txUpdateError.message });
      } else {
        logStep("Transaction marked as failed", { reason: failedReason, hadDecline: !!decline });
      }
    }

    return new Response(JSON.stringify({ received: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 200,
    });

  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    logStep("ERROR", { message: errorMessage });
    
    return new Response(JSON.stringify({ 
      error: errorMessage 
    }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 500,
    });
  }
});