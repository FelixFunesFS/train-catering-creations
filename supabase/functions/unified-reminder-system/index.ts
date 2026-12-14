import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.52.1';
import { 
  EMAIL_CONFIGS,
  generateStandardEmail,
  getEmailContentBlocks
} from '../_shared/emailTemplates.ts';
import { requireAdminOrInternal } from '../_shared/security.ts';
import { formatDateToString, addDays, subtractDays, getTodayString } from '../_shared/dateHelpers.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// ============================================================================
// KILL SWITCH: Disable all automated reminder emails (set to false to re-enable)
// Disabled 2026-04-29 per admin request. Workflow automations (Section 1) and
// manual reminder triggers remain active. Affects:
//  - 2a overdue_payment, 2b payment_due_soon (milestone)
//  - 3a event_7_day, 3b event_2_day
// ============================================================================
const EMAIL_REMINDERS_DISABLED = true;

const logStep = (step: string, details?: any) => {
  const detailsStr = details ? ` - ${JSON.stringify(details)}` : '';
  console.log(`[UNIFIED-REMINDERS] ${step}${detailsStr}`);
};

interface ReminderResult {
  type: string;
  count: number;
  sent: number;
}

interface WorkflowResult {
  markedOverdue: number;
  autoConfirmed: number;
  autoCompleted: number;
}

const handler = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    // Run by the scheduler or an admin only: this changes invoice and event statuses
    const denied = await requireAdminOrInternal(req, corsHeaders);
    if (denied) return denied;
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    logStep("Starting unified reminder and workflow system");

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayStr = getTodayString();
    const todayStartIso = today.toISOString();

    const reminderResults: ReminderResult[] = [];
    const workflowResults: WorkflowResult = {
      markedOverdue: 0,
      autoConfirmed: 0,
      autoCompleted: 0
    };
    const errors: string[] = [];

    // ============================================
    // SECTION 1: WORKFLOW AUTOMATIONS
    // ============================================

    // 1a. Auto-mark overdue invoices
    logStep("Checking for overdue invoices");
    const { data: overdueInvoices, error: overdueError } = await supabase
      .from('invoices')
      .select('id, due_date, workflow_status')
      .in('workflow_status', ['sent', 'viewed', 'approved', 'payment_pending', 'partially_paid'])
      .lt('due_date', todayStr);

    if (!overdueError && overdueInvoices) {
      for (const invoice of overdueInvoices) {
        const { error: updateError } = await supabase
          .from('invoices')
          .update({
            workflow_status: 'overdue',
            status_changed_by: 'unified_reminder_system',
            last_status_change: new Date().toISOString()
          })
          .eq('id', invoice.id);

        if (!updateError) {
          workflowResults.markedOverdue++;
          await supabase.from('workflow_state_log').insert({
            entity_type: 'invoices',
            entity_id: invoice.id,
            previous_status: invoice.workflow_status,
            new_status: 'overdue',
            changed_by: 'unified_reminder_system',
            change_reason: 'Payment past due date'
          });
        } else {
          errors.push(`Failed to mark invoice ${invoice.id} as overdue`);
        }
      }
    }

    // 1b. Auto-confirm events when fully paid
    logStep("Checking for events to auto-confirm");
    const { data: paidInvoices, error: paidError } = await supabase
      .from('invoices')
      .select('id, quote_request_id, workflow_status')
      .eq('workflow_status', 'paid')
      .not('quote_request_id', 'is', null);

    if (!paidError && paidInvoices) {
      for (const invoice of paidInvoices) {
        const { data: existingQuote } = await supabase
          .from('quote_requests')
          .select('workflow_status')
          .eq('id', invoice.quote_request_id)
          .single();

        if (existingQuote && !['confirmed', 'in_progress', 'completed'].includes(existingQuote.workflow_status)) {
          const { error: quoteUpdateError } = await supabase
            .from('quote_requests')
            .update({
              workflow_status: 'confirmed',
              status_changed_by: 'unified_reminder_system',
              last_status_change: new Date().toISOString()
            })
            .eq('id', invoice.quote_request_id);

          if (!quoteUpdateError) {
            workflowResults.autoConfirmed++;
            await supabase.from('workflow_state_log').insert({
              entity_type: 'quote_requests',
              entity_id: invoice.quote_request_id,
              previous_status: existingQuote.workflow_status,
              new_status: 'confirmed',
              changed_by: 'unified_reminder_system',
              change_reason: 'Payment received - event auto-confirmed'
            });
          }
        }
      }
    }

    // 1c. Auto-complete events (day after event date)
    logStep("Checking for events to auto-complete");
    const yesterdayStr = subtractDays(todayStr, 1);

    const { data: completableQuotes, error: completeError } = await supabase
      .from('quote_requests')
      .select('id, event_date, workflow_status')
      .eq('workflow_status', 'confirmed')
      .lt('event_date', yesterdayStr);

    if (!completeError && completableQuotes) {
      for (const quote of completableQuotes) {
        const { error: updateError } = await supabase
          .from('quote_requests')
          .update({
            workflow_status: 'completed',
            status_changed_by: 'unified_reminder_system',
            last_status_change: new Date().toISOString()
          })
          .eq('id', quote.id);

        if (!updateError) {
          workflowResults.autoCompleted++;
          await supabase.from('workflow_state_log').insert({
            entity_type: 'quote_requests',
            entity_id: quote.id,
            previous_status: 'confirmed',
            new_status: 'completed',
            changed_by: 'unified_reminder_system',
            change_reason: 'Event date passed'
          });
        }
      }
    }

    logStep("Workflow automations completed", workflowResults);

    // ============================================
    // SECTION 2: PAYMENT REMINDERS
    // ============================================

    // 2a. Overdue payment reminders
    logStep("Processing overdue payment reminders");
    let overdueReminders = 0;
    if (EMAIL_REMINDERS_DISABLED) {
      logStep("Skipping 2a overdue_payment reminders - EMAIL_REMINDERS_DISABLED");
      reminderResults.push({ type: 'overdue_payment', count: 0, sent: 0, disabled: true } as any);
    } else {
    const { data: overdueForReminder } = await supabase
      .from('invoices')
      .select(`
        id, total_amount, due_date, quote_request_id, workflow_status, last_status_change,
        quote_requests (email, contact_name, event_name, event_date)
      `)
      .eq('workflow_status', 'overdue');

    if (overdueForReminder) {
      for (const invoice of overdueForReminder as any) {
        if (!invoice.quote_requests?.email) continue;

        // 24-hour post-approval cooldown (safety valve; typically won't apply to overdue)
        if (invoice.workflow_status && ['approved', 'payment_pending'].includes(invoice.workflow_status) && invoice.last_status_change) {
          const hoursSinceStatusChange = (Date.now() - new Date(invoice.last_status_change).getTime()) / (1000 * 60 * 60);
          if (Number.isFinite(hoursSinceStatusChange) && hoursSinceStatusChange < 24) {
            logStep('Skipping overdue reminder due to 24h post-approval cooldown', {
              invoice_id: invoice.id,
              hours_since_status_change: Math.round(hoursSinceStatusChange * 10) / 10,
            });
            continue;
          }
        }

        // 3-DAY COOLDOWN: Check if ANY payment reminder was sent in the last 3 days
        const threeDaysAgoIso = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
        const { data: recentReminder } = await supabase
          .from('reminder_logs')
          .select('id')
          .eq('invoice_id', invoice.id)
          .in('reminder_type', ['payment_due', 'payment_due_soon', 'overdue_payment'])
          .gte('sent_at', threeDaysAgoIso)
          .maybeSingle();

        if (!recentReminder) {
          // Compute TRUE remaining balance (not gross invoice total).
          // Prevents inflated amounts on partially-paid invoices that went overdue.
          const { data: paidTxns } = await supabase
            .from('payment_transactions')
            .select('amount')
            .eq('invoice_id', invoice.id)
            .eq('status', 'completed');
          const totalPaid = (paidTxns ?? []).reduce((sum: number, t: any) => sum + (t.amount ?? 0), 0);
          const trueBalance = Math.max(0, (invoice.total_amount ?? 0) - totalPaid);

          // Skip if invoice is actually fully paid (stale 'overdue' status).
          if (trueBalance <= 0) {
            logStep('Skipping overdue reminder - invoice is fully paid', {
              invoice_id: invoice.id,
              total_amount: invoice.total_amount,
              total_paid: totalPaid,
            });
            continue;
          }

          // Look up the next pending milestone for milestone-aware subject/hero.
          const { data: nextMilestone } = await supabase
            .from('payment_milestones')
            .select('milestone_type, is_due_now')
            .eq('invoice_id', invoice.id)
            .eq('status', 'pending')
            .order('due_date', { ascending: true })
            .limit(1)
            .maybeSingle();

          // Canonical customer-facing renderer + payment link
          const { error: emailError } = await supabase.functions.invoke('send-payment-reminder', {
            body: {
              invoiceId: invoice.id,
              customerEmail: invoice.quote_requests.email,
              customerName: invoice.quote_requests.contact_name,
              eventName: invoice.quote_requests.event_name,
              balanceRemaining: trueBalance,
              daysOverdue: invoice.due_date ? Math.max(0, Math.ceil((Date.now() - new Date(invoice.due_date).getTime()) / (1000 * 60 * 60 * 24))) : 0,
              urgency: 'high',
              milestoneType: nextMilestone?.milestone_type,
              isDueNow: nextMilestone?.is_due_now,
            }
          });

          if (!emailError) {
            await supabase.from('reminder_logs').insert({
              invoice_id: invoice.id,
              reminder_type: 'overdue_payment',
              recipient_email: invoice.quote_requests.email,
              urgency: 'high'
            });
            overdueReminders++;
          }
        }
      }
    }
    reminderResults.push({ type: 'overdue_payment', count: overdueForReminder?.length || 0, sent: overdueReminders });
    } // end EMAIL_REMINDERS_DISABLED gate for 2a

    // 2b. Upcoming milestone payment reminders (3 days out)
    logStep("Processing milestone payment reminders");
    let milestoneReminders = 0;
    if (EMAIL_REMINDERS_DISABLED) {
      logStep("Skipping 2b payment_due_soon reminders - EMAIL_REMINDERS_DISABLED");
      reminderResults.push({ type: 'payment_due_soon', count: 0, sent: 0, disabled: true } as any);
    } else {
    const threeDaysFromNowStr = addDays(todayStr, 3);

    const { data: upcomingMilestones } = await supabase
      .from('payment_milestones')
      .select(`
        id, due_date, amount_cents, milestone_type, is_due_now, invoice_id,
        invoices (
          workflow_status,
          last_status_change,
          quote_request_id,
          quote_requests (email, contact_name, event_name)
        )
      `)
      .eq('status', 'pending')
      .lte('due_date', threeDaysFromNowStr)
      .gte('due_date', todayStr);

    if (upcomingMilestones) {
      for (const milestone of upcomingMilestones as any) {
        const email = milestone.invoices?.quote_requests?.email;
        if (!email) continue;

        const invoiceStatus: string | undefined = milestone.invoices?.workflow_status;
        
        // APPROVAL GUARD: Only send reminders for approved invoices
        const approvedStatuses = ['approved', 'payment_pending', 'partially_paid', 'overdue'];
        if (!invoiceStatus || !approvedStatuses.includes(invoiceStatus)) {
          logStep('Skipping milestone reminder - invoice not approved', {
            invoice_id: milestone.invoice_id,
            invoice_status: invoiceStatus
          });
          continue;
        }

        // 24-hour post-approval cooldown (prevents nagging immediately after approval)
        const lastStatusChange: string | undefined = milestone.invoices?.last_status_change;
        if (lastStatusChange) {
          const hoursSinceStatusChange = (Date.now() - new Date(lastStatusChange).getTime()) / (1000 * 60 * 60);
          if (Number.isFinite(hoursSinceStatusChange) && hoursSinceStatusChange < 24) {
            logStep('Skipping milestone reminder due to 24h post-approval cooldown', {
              invoice_id: milestone.invoice_id,
              invoice_status: invoiceStatus,
              hours_since_status_change: Math.round(hoursSinceStatusChange * 10) / 10,
              milestone_due_date: milestone.due_date,
            });
            continue;
          }
        }

        // 3-DAY COOLDOWN: Check if ANY payment reminder was sent in the last 3 days
        const threeDaysAgoIso = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
        const { data: recentReminder } = await supabase
          .from('reminder_logs')
          .select('id')
          .eq('invoice_id', milestone.invoice_id)
          .in('reminder_type', ['payment_due', 'payment_due_soon', 'overdue_payment'])
          .gte('sent_at', threeDaysAgoIso)
          .maybeSingle();

        if (!recentReminder) {
          // Canonical customer-facing renderer + payment link with milestone context
          const { error: emailError } = await supabase.functions.invoke('send-payment-reminder', {
            body: {
              invoiceId: milestone.invoice_id,
              customerEmail: email,
              customerName: milestone.invoices?.quote_requests?.contact_name,
              eventName: milestone.invoices?.quote_requests?.event_name,
              balanceRemaining: milestone.amount_cents ?? 0,
              daysOverdue: 0,
              urgency: 'medium',
              milestoneType: milestone.milestone_type,
              isDueNow: milestone.is_due_now
            }
          });

          if (!emailError) {
            await supabase.from('reminder_logs').insert({
              invoice_id: milestone.invoice_id,
              reminder_type: 'payment_due_soon',
              recipient_email: email,
              urgency: 'medium'
            });
            milestoneReminders++;
          }
        }
      }
    }
    reminderResults.push({ type: 'payment_due_soon', count: upcomingMilestones?.length || 0, sent: milestoneReminders });
    } // end EMAIL_REMINDERS_DISABLED gate for 2b

    // ============================================
    // SECTION 3: EVENT REMINDERS
    // ============================================

    // 3a. 7-day event reminder (final details confirmation)
    logStep("Processing 7-day event reminders");
    let sevenDayReminders = 0;
    if (EMAIL_REMINDERS_DISABLED) {
      logStep("Skipping 3a event_7_day reminders - EMAIL_REMINDERS_DISABLED");
      reminderResults.push({ type: 'event_7_day', count: 0, sent: 0, disabled: true } as any);
    } else {
    const sevenDaysFromNowStr = addDays(todayStr, 7);

    const { data: sevenDayEvents } = await supabase
      .from('quote_requests')
      // Select full quote payload so canonical blocks (event_details + menu_summary) have required context
      .select('*')
      .eq('workflow_status', 'confirmed')
      .eq('event_date', sevenDaysFromNowStr);

    if (sevenDayEvents) {
      for (const event of sevenDayEvents) {
        // Dedup keyed on quote_request_id (event.id) when available, falling back to recipient_email.
        // This prevents the rare case where one customer email has multiple events on the same target date.
        const dedupQuery = supabase
          .from('reminder_logs')
          .select('id')
          .eq('reminder_type', 'event_7_day')
          .gte('sent_at', todayStr);
        const { data: recentReminder } = event.id
          ? await dedupQuery.eq('quote_request_id', event.id).maybeSingle()
          : await dedupQuery.eq('recipient_email', event.email).maybeSingle();

        if (!recentReminder) {
          const emailHtml = generateStandardEmail({
            preheaderText: 'Your event is one week away—let’s confirm the final details.',
            heroSection: {
              badge: '📅 1 WEEK AWAY',
              title: 'Final Details Confirmation',
              subtitle: event.event_name,
              variant: 'gold'
            },
            quote: event,
            contentBlocks: [
              { type: 'text', data: { html: `<p style="font-size:16px;margin:0 0 16px 0;">Dear ${event.contact_name || 'Valued Customer'},</p><p style="font-size:15px;margin:0 0 16px 0;line-height:1.6;">Your event is just <strong>one week away</strong>! Please review and confirm any final updates.</p>` } },
              { type: 'event_details' },
              { type: 'menu_summary' },
              { type: 'text', data: { html: `<p style="font-size:15px;margin:16px 0 0 0;line-height:1.6;">If anything has changed (guest count, dietary needs, access/setup timing), reply to this email or call us at <a href="tel:+18439700265" style="color:#DC143C;">(843) 970-0265</a>.</p>` } },
            ],
          });

          const { error: emailError } = await supabase.functions.invoke('send-smtp-email', {
            body: { to: event.email, subject: `Final Details Confirmation - ${event.event_name} in 1 Week`, html: emailHtml }
          });

          if (!emailError) {
            await supabase.from('reminder_logs').insert({
              reminder_type: 'event_7_day',
              recipient_email: event.email,
              quote_request_id: event.id,
              urgency: 'high'
            });
            sevenDayReminders++;
          }
        }
      }
    }
    reminderResults.push({ type: 'event_7_day', count: sevenDayEvents?.length || 0, sent: sevenDayReminders });
    } // end EMAIL_REMINDERS_DISABLED gate for 3a

    // 3b. 2-day event reminder
    logStep("Processing 2-day event reminders");
    let twoDayReminders = 0;
    if (EMAIL_REMINDERS_DISABLED) {
      logStep("Skipping 3b event_2_day reminders - EMAIL_REMINDERS_DISABLED");
      reminderResults.push({ type: 'event_2_day', count: 0, sent: 0, disabled: true } as any);
    } else {
    const twoDaysFromNowStr = addDays(todayStr, 2);

    const { data: twoDayEvents } = await supabase
      .from('quote_requests')
      .select('*')
      .eq('workflow_status', 'confirmed')
      .eq('event_date', twoDaysFromNowStr);

    if (twoDayEvents) {
      for (const event of twoDayEvents) {
        // Dedup keyed on quote_request_id (event.id) when available, falling back to recipient_email.
        const dedupQuery = supabase
          .from('reminder_logs')
          .select('id')
          .eq('reminder_type', 'event_2_day')
          .gte('sent_at', todayStr);
        const { data: recentReminder } = event.id
          ? await dedupQuery.eq('quote_request_id', event.id).maybeSingle()
          : await dedupQuery.eq('recipient_email', event.email).maybeSingle();

        if (!recentReminder) {
          const emailHtml = generateStandardEmail({
            preheaderText: 'Your catering event is in 2 days—here are the key logistics.',
            heroSection: {
              badge: '⏱️ 48 HOURS',
              title: 'We’ll See You Soon',
              subtitle: event.event_name,
              variant: 'crimson'
            },
            quote: event,
            contentBlocks: [
              { type: 'text', data: { html: `<p style="font-size:16px;margin:0 0 16px 0;">Dear ${event.contact_name || 'Valued Customer'},</p><p style="font-size:15px;margin:0 0 16px 0;line-height:1.6;">We’re excited to cater your event in <strong>2 days</strong>. Below are the details we have on file.</p>` } },
              { type: 'event_details' },
              { type: 'menu_summary' },
              { type: 'text', data: { html: `<p style="font-size:15px;margin:16px 0 0 0;line-height:1.6;">Day-of questions or venue access updates? Call <a href="tel:+18439700265" style="color:#DC143C;">(843) 970-0265</a>.</p>` } },
            ],
          });

          const { error: emailError } = await supabase.functions.invoke('send-smtp-email', {
            body: { to: event.email, subject: `Your Event is in 2 Days! - ${event.event_name}`, html: emailHtml }
          });

          if (!emailError) {
            await supabase.from('reminder_logs').insert({
              reminder_type: 'event_2_day',
              recipient_email: event.email,
              quote_request_id: event.id,
              urgency: 'urgent'
            });
            twoDayReminders++;
          }
        }
      }
    }
    reminderResults.push({ type: 'event_2_day', count: twoDayEvents?.length || 0, sent: twoDayReminders });
    } // end EMAIL_REMINDERS_DISABLED gate for 3b

    // 3c. Post-event thank you: now manual-only (triggered from admin dashboard)
    logStep("Post-event thank you emails are manual-only - skipping");
    reminderResults.push({ type: 'post_event_thankyou', count: 0, sent: 0 });

    // ============================================
    // SUMMARY
    // ============================================
    const totalSent = reminderResults.reduce((sum, r) => sum + r.sent, 0);
    
    logStep("Unified reminder system completed", {
      workflow: workflowResults,
      reminders: reminderResults,
      totalEmailsSent: totalSent,
      errors: errors.length
    });

    return new Response(
      JSON.stringify({
        success: true,
        workflow: workflowResults,
        reminders: reminderResults,
        totalEmailsSent: totalSent,
        errors: errors.length > 0 ? errors : undefined
      }),
      {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );

  } catch (error) {
    console.error('Error in unified-reminder-system:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
    return new Response(
      JSON.stringify({ error: errorMessage, success: false }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      }
    );
  }
};

serve(handler);
