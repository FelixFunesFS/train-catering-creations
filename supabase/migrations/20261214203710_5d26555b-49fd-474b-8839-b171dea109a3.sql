CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role user_role)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role
  ) AND (
    _user_id = auth.uid()
    OR COALESCE(auth.role(), 'service_role') NOT IN ('anon', 'authenticated')
    OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin')
  );
$function$;

CREATE OR REPLACE FUNCTION public.has_any_role(_user_id uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT role::text
  FROM public.user_roles
  WHERE user_id = _user_id
    AND role IN ('admin', 'staff')
    AND (
      _user_id = auth.uid()
      OR COALESCE(auth.role(), 'service_role') NOT IN ('anon', 'authenticated')
      OR EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'admin')
    )
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION public.force_recalculate_invoice_totals(p_invoice_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_subtotal INTEGER;
  v_tax_amount INTEGER;
  v_is_gov BOOLEAN;
  v_tax_rate NUMERIC := 0.09;
  v_discount_amount INTEGER;
  v_discount_type TEXT;
  v_discount_value INTEGER;
  v_taxable_amount INTEGER;
BEGIN
  -- Admins and the backend only
  IF COALESCE(auth.role(), 'service_role') IN ('anon', 'authenticated') AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Not authorized' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(SUM(total_price), 0) INTO v_subtotal
  FROM invoice_line_items WHERE invoice_id = p_invoice_id;

  SELECT discount_amount, discount_type
  INTO v_discount_value, v_discount_type
  FROM invoices WHERE id = p_invoice_id;

  v_discount_amount := 0;
  IF v_discount_value IS NOT NULL AND v_discount_value > 0 THEN
    IF v_discount_type = 'percentage' THEN
      v_discount_amount := ROUND(v_subtotal * (v_discount_value::NUMERIC / 100));
    ELSIF v_discount_type = 'fixed' THEN
      v_discount_amount := v_discount_value;
    END IF;
  END IF;

  v_taxable_amount := GREATEST(v_subtotal - v_discount_amount, 0);

  SELECT COALESCE(qr.compliance_level = 'government', false) OR COALESCE(qr.requires_po_number, false)
  INTO v_is_gov
  FROM invoices i
  LEFT JOIN quote_requests qr ON i.quote_request_id = qr.id
  WHERE i.id = p_invoice_id;

  v_tax_amount := CASE WHEN v_is_gov THEN 0 ELSE ROUND(v_taxable_amount * v_tax_rate) END;

  UPDATE invoices
  SET subtotal = v_subtotal,
      tax_amount = v_tax_amount,
      total_amount = v_taxable_amount + v_tax_amount,
      updated_at = NOW()
  WHERE id = p_invoice_id;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.force_recalculate_invoice_totals(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.can_access_estimate(text, uuid) FROM PUBLIC, anon, authenticated;