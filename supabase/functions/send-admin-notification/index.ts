// Supabase Edge Function for sending admin notifications
// REFACTORED: Uses generateStandardEmail() for consistent branding
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.52.1';
import { buildAdminNotificationEmail } from './buildEmail.ts';
import { internalHeaders, requireAdminOrInternal } from '../_shared/security.ts';
import { formatCurrency } from '../_shared/emailTemplates.ts';
import { eventUrl } from '../_shared/visitorAlerts.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

interface AdminNotificationRequest {
  invoiceId: string;
  notificationType: 'customer_approval' | 'change_request' | 'payment_received' | 'payment_failed' | 'overpayment';
  metadata?: Record<string, any>;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const denied = await requireAdminOrInternal(req, corsHeaders);
    if (denied) return denied;
    const { invoiceId, notificationType, metadata = {} }: AdminNotificationRequest = await req.json();

    console.log(`[Admin Notification] Type: ${notificationType}, Invoice: ${invoiceId}`);

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    // Fetch invoice with quote data
    const { data: invoice, error: invoiceError } = await supabase
      .from('invoices')
      .select(`*,quote_requests!invoices_quote_request_id_fkey(*)`)
      .eq('id', invoiceId)
      .single();

    if (invoiceError || !invoice) {
      throw new Error(`Invoice not found: ${invoiceError?.message}`);
    }

    const quote = invoice.quote_requests as any;

    // Fetch line items for menu context
    const { data: lineItems } = await supabase
      .from('invoice_line_items')
      .select('*')
      .eq('invoice_id', invoiceId)
      .order('sort_order', { ascending: true });

    const siteUrl = Deno.env.get('SITE_URL') || 'https://www.soultrainseatery.com';

    // Build email based on notification type
    const emailContent = buildAdminNotificationEmail(
      notificationType,
      quote,
      invoice,
      lineItems || [],
      metadata,
      siteUrl
    );

    const { error: emailError } = await supabase.functions.invoke('send-smtp-email', {
      body: {
        to: 'soultrainseatery@gmail.com',
        subject: emailContent.subject,
        html: emailContent.html,
      }
    });

    if (emailError) {
      console.error('[Admin Notification] Email failed:', emailError);
      throw emailError;
    }

    // Phone alert alongside the email, for admins who switched that kind on (never blocks the email)
    try {
      const amount = typeof metadata.amount === 'number' ? `: ${formatCurrency(metadata.amount)}` : '';
      const eventPage = eventUrl(quote?.id);
      const who = `${quote?.contact_name || 'Customer'} · ${quote?.event_name || 'Event'}${invoice.invoice_number ? ` (${invoice.invoice_number})` : ''}`;
      const push: Record<string, { alertType: 'quote' | 'payment'; title: string; url: string }> = {
        customer_approval: { alertType: 'quote', title: 'Estimate approved', url: eventPage },
        change_request: { alertType: 'quote', title: 'Change requested', url: '/admin?view=events&panel=changes' },
        payment_received: { alertType: 'payment', title: 'Payment received', url: eventPage },
        payment_failed: { alertType: 'payment', title: 'Card declined', url: '/admin?view=billing&filter=declined' },
        overpayment: { alertType: 'payment', title: 'Overpayment to review', url: eventPage },
      };
      const p = push[notificationType];
      if (p) {
        await supabase.functions.invoke('send-push-notification', {
          headers: internalHeaders(),
          body: {
            alertType: p.alertType,
            payload: { title: `${p.title}${amount}`, body: who, tag: `${notificationType}-${invoiceId}`, data: { url: p.url } },
          },
        });
      }
    } catch (pushError) {
      console.warn('[Admin Notification] Phone alert failed (non-critical):', pushError);
    }

    console.log(`[Admin Notification] Sent successfully: ${notificationType}`);

    return new Response(
      JSON.stringify({ success: true, notificationType }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (error: any) {
    console.error('[Admin Notification] Error:', error);
    return new Response(
      JSON.stringify({ error: error.message }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
};

serve(handler);
