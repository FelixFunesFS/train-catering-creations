import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@14.21.0";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.52.1';
import { createErrorResponse, createUnauthorizedResponse, isInternalRequest, verifyAdminAuth, verifyInvoiceAccess } from '../_shared/security.ts';
import { bookingDepositCovered } from '../_shared/bookingConfirmation.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY')!;

const supabase = createClient(supabaseUrl, supabaseServiceKey);
const stripe = new Stripe(stripeSecretKey, { apiVersion: "2023-10-16" });

interface VerifyPaymentRequest {
  session_id: string;
  access_token?: string;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { session_id, access_token }: VerifyPaymentRequest = await req.json();
    
    if (!session_id || typeof session_id !== 'string' || session_id.length > 200) {
      throw new Error('Session ID is required');
    }

    // The caller must hold the estimate link of the invoice this payment belongs to, or be an admin
    const { data: owned } = await supabase
      .from('payment_transactions')
      .select('invoice_id')
      .eq('stripe_session_id', session_id)
      .maybeSingle();
    if (!owned?.invoice_id) return createUnauthorizedResponse('Unauthorized', corsHeaders);
    const allowed = (typeof access_token === 'string' && access_token.length > 0 && await verifyInvoiceAccess(owned.invoice_id, access_token))
      || isInternalRequest(req) || (await verifyAdminAuth(req)).isAdmin;
    if (!allowed) return createUnauthorizedResponse('Unauthorized', corsHeaders);

    console.log('Verifying payment for session');

    // Retrieve the checkout session from Stripe
    const session = await stripe.checkout.sessions.retrieve(session_id);
    
    if (!session) {
      throw new Error('Session not found');
    }

    console.log('Session status:', session.payment_status);

    // Record a payment Stripe confirms as paid. Anything else is left as it is:
    // a bank payment still clearing, or an unfinished page, is not a failure.
    const paid = session.payment_status === 'paid';
    const { data: transaction, error: updateError } = paid
      ? await supabase
          .from('payment_transactions')
          .update({
            status: 'completed',
            processed_at: new Date().toISOString(),
            stripe_payment_intent_id: session.payment_intent as string,
          })
          .eq('stripe_session_id', session_id)
          .select()
          .single()
      : await supabase
          .from('payment_transactions')
          .select()
          .eq('stripe_session_id', session_id)
          .single();

    if (updateError) {
      console.error('Error updating transaction');
      throw new Error('Failed to update payment record');
    }

    // Hoist variables so they're accessible in the response
    let isFullyPaid = false;
    let totalPaid = 0;
    let invoiceTotal = 0;

    // If payment was successful, update invoice and milestone status
    if (session.payment_status === 'paid' && transaction) {
      // Calculate total paid for this invoice
      const { data: allTxs } = await supabase
        .from('payment_transactions')
        .select('amount')
        .eq('invoice_id', transaction.invoice_id)
        .eq('status', 'completed');
      
      const { data: invoiceData } = await supabase
        .from('invoices')
        .select('total_amount')
        .eq('id', transaction.invoice_id)
        .single();
      
      totalPaid = (allTxs || []).reduce((sum, t) => sum + t.amount, 0);
      invoiceTotal = invoiceData?.total_amount ?? 0;
      isFullyPaid = invoiceData ? totalPaid >= invoiceData.total_amount : false;
      
      console.log('Payment verification:', { totalPaid, invoiceTotal, isFullyPaid });
      
      // Update invoice workflow_status based on payment progress
      const { error: invoiceUpdateError } = await supabase
        .from('invoices')
        .update({
          workflow_status: isFullyPaid ? 'paid' : 'partially_paid',
          ...(isFullyPaid && { paid_at: new Date().toISOString() }),
        })
        .eq('id', transaction.invoice_id);

      const { data: planSteps } = await supabase
        .from('payment_milestones')
        .select('amount_cents, due_date')
        .eq('invoice_id', transaction.invoice_id);

      if (bookingDepositCovered(totalPaid, invoiceTotal, planSteps ?? [])) {
        const { data: invQ } = await supabase.from('invoices').select('quote_request_id').eq('id', transaction.invoice_id).single();
        if (invQ?.quote_request_id) {
          await supabase.from('quote_requests').update({ workflow_status: 'confirmed' })
            .eq('id', invQ.quote_request_id).in('workflow_status', ['approved', 'awaiting_payment', 'paid']);
        }
      }

      if (invoiceUpdateError) {
        console.error('Error updating invoice status:', invoiceUpdateError.message);
      } else {
        console.log(`Invoice marked as ${isFullyPaid ? 'paid' : 'partially_paid'}`);
      }

      // Update the matching milestone to paid -- only for non-custom payments with exact match
      if (transaction.payment_type !== 'custom') {
        const { data: milestones } = await supabase
          .from('payment_milestones')
          .select('id, amount_cents')
          .eq('invoice_id', transaction.invoice_id)
          .eq('status', 'pending')
          .order('due_date', { ascending: true });
        
        if (milestones?.length) {
          const exactMatch = milestones.find(m => m.amount_cents === transaction.amount);
          if (exactMatch) {
            const { error: milestoneError } = await supabase
              .from('payment_milestones')
              .update({ status: 'paid' })
              .eq('id', exactMatch.id);
            
            if (milestoneError) {
              console.error('Error updating milestone:', milestoneError.message);
            } else {
              console.log('Milestone marked as paid:', exactMatch.id);
            }
          } else {
            console.log('No exact milestone match, skipping direct marking');
          }
        }
      } else {
        console.log('Custom payment -- skipping milestone marking');
      }

      // Add payment to history (check if not already exists)
      const { data: existingHistory } = await supabase
        .from('payment_history')
        .select('id')
        .eq('stripe_payment_intent_id', session.payment_intent as string)
        .single();
      
      if (!existingHistory) {
        const { error: historyError } = await supabase
          .from('payment_history')
          .insert({
            invoice_id: transaction.invoice_id,
            amount: transaction.amount,
            status: 'completed',
            payment_method: 'stripe',
            stripe_payment_intent_id: session.payment_intent as string,
          });

        if (historyError) {
          console.error('Error adding payment history');
        }
      }
    }

    return new Response(
      JSON.stringify({ 
        success: true,
        payment_status: session.payment_status,
        transaction_id: transaction.id,
        invoice_id: transaction.invoice_id,
        amount_total: session.amount_total,
        payment_type: transaction.payment_type,
        is_fully_paid: isFullyPaid,
        total_paid: totalPaid,
        invoice_total: invoiceTotal,
      }),
      { 
        headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
      }
    );

  } catch (error) {
    return createErrorResponse(error, 'verify-payment', corsHeaders);
  }
};

serve(handler);
