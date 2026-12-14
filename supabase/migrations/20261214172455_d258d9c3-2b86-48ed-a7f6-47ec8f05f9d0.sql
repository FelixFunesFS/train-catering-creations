ALTER TABLE public.payment_transactions ADD COLUMN IF NOT EXISTS bank_processing_at timestamptz;

COMMENT ON COLUMN public.payment_transactions.bank_processing_at IS 'Set when Stripe reports a bank (ACH) debit was submitted and is clearing. NULL for card attempts and unfinished checkouts.';

CREATE OR REPLACE FUNCTION public.get_processing_online_payment(access_token text)
 RETURNS TABLE(amount integer, created_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT pt.amount, pt.created_at
  FROM payment_transactions pt
  JOIN invoices i ON i.id = pt.invoice_id
  WHERE i.customer_access_token::text = access_token
    AND (i.token_expires_at IS NULL OR i.token_expires_at > now())
    AND pt.status = 'pending'
    AND pt.bank_processing_at IS NOT NULL
  ORDER BY pt.created_at DESC
  LIMIT 1;
$function$;