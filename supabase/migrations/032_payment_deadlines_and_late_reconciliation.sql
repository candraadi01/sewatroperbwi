-- Keep an unpaid balance collectable after the trip closes. An overdue invoice requires an Admin deadline.
ALTER TABLE public.bookings ADD COLUMN balance_payment_expires_at timestamptz;

CREATE OR REPLACE FUNCTION public.prepare_balance_payment(p_booking_id uuid,p_user_id uuid,p_key uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE b bookings; a payment_attempts; deadline timestamptz;
BEGIN
 SELECT * INTO b FROM bookings WHERE id=p_booking_id AND user_id=p_user_id FOR UPDATE;
 IF NOT FOUND OR b.amount_paid<1 OR b.outstanding<1 OR b.status NOT IN ('payment_received','confirmed','in_progress','completed')
   THEN RAISE EXCEPTION 'Booking not eligible for balance payment'; END IF;
 deadline:=b.balance_payment_expires_at;
 IF deadline IS NULL AND coalesce(b.terms_snapshot->>'balance_deadline_hours','') ~ '^[0-9]{1,3}$' THEN
   deadline:=((b.service_date+b.start_time) AT TIME ZONE 'Asia/Jakarta')-make_interval(hours=>(b.terms_snapshot->>'balance_deadline_hours')::integer);
 END IF;
 IF deadline IS NOT NULL AND deadline<=now() THEN RAISE EXCEPTION 'Balance payment deadline expired'; END IF;
 SELECT * INTO a FROM payment_attempts WHERE booking_id=b.id AND purpose='balance' AND status IN ('pending','authorized')
   ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
 IF a.id IS NOT NULL AND a.expires_at IS NOT NULL AND a.expires_at<=now()
   THEN RAISE EXCEPTION 'Balance invoice requires reconciliation'; END IF;
 IF a.id IS NULL THEN
   INSERT INTO payment_attempts(booking_id,midtrans_order_id,purpose,expected_amount,idempotency_key,expires_at)
   VALUES(b.id,b.booking_code||'-B-'||substr(replace(p_key::text,'-',''),1,10),'balance',b.outstanding,p_key::text,deadline)
   RETURNING * INTO a;
 ELSIF a.expires_at IS NULL AND deadline IS NOT NULL THEN
   UPDATE payment_attempts SET expires_at=deadline WHERE id=a.id RETURNING * INTO a;
 END IF;
 RETURN jsonb_build_object('booking',to_jsonb(b),'attempt',to_jsonb(a));
END $$;

CREATE FUNCTION public.admin_extend_balance_deadline(p_id uuid,p_until timestamptz,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings;
BEGIN
 IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 IF p_until IS NULL OR p_until<=now() OR p_until>now()+interval '30 days'
   OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Invalid deadline'; END IF;
 SELECT * INTO STRICT b FROM public.bookings WHERE id=p_id FOR UPDATE;
 IF b.amount_paid<1 OR b.outstanding<1 OR b.status NOT IN ('payment_received','confirmed','in_progress','completed')
   THEN RAISE EXCEPTION 'Balance unavailable'; END IF;
 IF EXISTS(SELECT 1 FROM public.payment_attempts a WHERE a.booking_id=p_id AND a.purpose='balance'
   AND a.status IN ('pending','authorized') AND a.snap_token IS NOT NULL AND a.expires_at<=now())
   THEN RAISE EXCEPTION 'Previous Midtrans invoice must be reconciled before extending'; END IF;
 UPDATE public.bookings SET balance_payment_expires_at=p_until WHERE id=p_id;
 UPDATE public.payment_attempts SET expires_at=p_until WHERE booking_id=p_id AND purpose='balance'
   AND status='pending' AND snap_token IS NULL;
 INSERT INTO public.booking_status_history(booking_id,old_status,new_status,changed_by,reason)
 VALUES(b.id,b.status,b.status,auth.uid(),left('Perpanjangan pelunasan: '||p_reason,1000));
END $$;
REVOKE ALL ON FUNCTION public.admin_extend_balance_deadline(uuid,timestamptz,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_extend_balance_deadline(uuid,timestamptz,text) TO authenticated;

-- Authenticated provider status remains stored in webhook_events. Late or time-ambiguous
-- credits await reconciliation without confirming a trip or enqueueing a paid receipt.

-- Apply after 017. This changes future processing and does not rewrite existing payments.
CREATE OR REPLACE FUNCTION public.apply_midtrans_event_with_deadline(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE
  a payment_attempts;
  b bookings;
  booking_id_for_order uuid;
  stored_event_id uuid;
  paid_total integer;
  provider_status text := p->>'transaction_status';
  provider_transaction_id text := nullif(p->>'transaction_id','');
  outcome text := provider_status;
  successful boolean;
  credited boolean;
BEGIN
  SELECT booking_id INTO STRICT booking_id_for_order
    FROM payment_attempts WHERE midtrans_order_id=p->>'order_id';
  -- Invoice preparation also locks the booking before its attempts.
  SELECT * INTO STRICT b FROM bookings WHERE id=booking_id_for_order FOR UPDATE;
  SELECT * INTO STRICT a FROM payment_attempts
    WHERE booking_id=b.id AND midtrans_order_id=p->>'order_id' FOR UPDATE;

  IF (p->>'gross_amount')::numeric IS DISTINCT FROM a.expected_amount::numeric THEN
    RAISE EXCEPTION 'Amount mismatch';
  END IF;
  IF a.midtrans_transaction_id IS NOT NULL AND
     a.midtrans_transaction_id IS DISTINCT FROM provider_transaction_id THEN
    RAISE EXCEPTION 'Transaction mismatch';
  END IF;

  successful := p->>'status_code' = '200' AND (
    (provider_status='settlement' AND coalesce(p->>'fraud_status','accept')='accept') OR
    (provider_status='capture' AND p->>'fraud_status'='accept')
  );
  INSERT INTO webhook_events(provider,event_id,order_id,raw_payload,signature_valid,processed)
    VALUES('midtrans',p->>'event_id',a.midtrans_order_id,p,true,false)
    ON CONFLICT(provider,event_id) DO NOTHING RETURNING id INTO stored_event_id;
  IF stored_event_id IS NULL THEN RETURN jsonb_build_object('duplicate',true); END IF;

  SELECT EXISTS(SELECT 1 FROM payment_ledger
    WHERE payment_attempt_id=a.id AND entry_type='payment') INTO credited;
  IF successful AND NOT credited AND a.expires_at IS NOT NULL AND
    coalesce(nullif(p->>'provider_paid_at','')::timestamptz,clock_timestamp())>a.expires_at THEN
    UPDATE webhook_events SET processed=true,processed_at=now(),process_result='requires_reconciliation_after_deadline' WHERE id=stored_event_id;
    RETURN jsonb_build_object('processed',true,'requires_reconciliation',true);
  END IF;
  IF successful THEN
    IF provider_transaction_id IS NULL OR
       (a.purpose='dp' AND a.expected_amount IS DISTINCT FROM b.dp_amount) OR
       (a.purpose='full' AND a.expected_amount IS DISTINCT FROM b.total_amount) OR
       (a.purpose='balance' AND NOT credited AND NOT EXISTS (
         SELECT 1 FROM payment_ledger WHERE booking_id=b.id AND entry_type='payment'
       )) OR a.purpose NOT IN ('dp','full','balance') THEN
      RAISE EXCEPTION 'Invalid payment purpose or transaction';
    END IF;
    IF NOT credited THEN
      SELECT coalesce(sum(amount),0)::integer+a.expected_amount INTO paid_total
        FROM payment_ledger WHERE booking_id=b.id AND entry_type='payment';
      INSERT INTO payment_ledger(booking_id,payment_attempt_id,entry_type,amount,balance_after,description)
        VALUES(b.id,a.id,'payment',a.expected_amount,paid_total,'Midtrans verified');
      UPDATE bookings SET amount_paid=paid_total,outstanding=greatest(0,total_amount-paid_total),
        status=CASE
          WHEN status IN ('approved','pending_payment') THEN 'payment_received'::booking_status
          WHEN status IN ('cancelled_by_admin','cancelled_by_buyer') THEN 'refund_pending'::booking_status
          ELSE status END
        WHERE id=b.id;
      outcome := 'credited';
    ELSE
      outcome := 'already_credited';
    END IF;
    UPDATE payment_attempts SET
      status=CASE WHEN provider_status='settlement' THEN 'settlement'::payment_attempt_status
                  ELSE 'captured'::payment_attempt_status END,
      paid_amount=expected_amount,midtrans_transaction_id=provider_transaction_id,
      fraud_status=coalesce(p->>'fraud_status',''),updated_at=now()
      WHERE id=a.id AND (NOT credited OR (a.status='captured' AND provider_status='settlement'));
  ELSIF provider_status IN ('refund','partial_refund') THEN
    -- Refund accounting requires a separate reconciliation of actual refund amounts.
    UPDATE bookings SET status='refund_pending' WHERE id=b.id AND status<>'refunded';
  ELSIF provider_status IN ('deny','cancel','expire','failure') THEN
    IF credited OR coalesce(a.paid_amount,0)>0 OR a.status IN ('captured','settlement') THEN
      outcome := 'requires_reconciliation_'||provider_status;
    ELSE
      UPDATE payment_attempts SET status=provider_status::payment_attempt_status,updated_at=now()
        WHERE id=a.id AND status IN ('pending','authorized');
    END IF;
  ELSIF provider_status='authorize' AND a.status='pending' AND NOT credited AND coalesce(a.paid_amount,0)=0 THEN
    UPDATE payment_attempts SET status='authorized',updated_at=now() WHERE id=a.id;
  ELSIF provider_status IN ('capture','settlement') THEN
    outcome := 'not_verified_as_success';
  END IF;

  UPDATE webhook_events SET processed=true,processed_at=now(),process_result=outcome WHERE id=stored_event_id;
  RETURN jsonb_build_object('processed',true,'booking_code',b.booking_code);
END $$;

REVOKE ALL ON FUNCTION apply_midtrans_event_with_deadline(jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION apply_midtrans_event_with_deadline(jsonb) TO service_role;

CREATE FUNCTION public.get_booking_late_payment_reviews(p_ids uuid[])
RETURNS TABLE(booking_id uuid,order_id text,expected_amount integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT DISTINCT a.booking_id,a.midtrans_order_id,a.expected_amount
 FROM public.payment_attempts a JOIN public.webhook_events e ON e.order_id=a.midtrans_order_id
 WHERE a.booking_id=ANY(p_ids) AND e.provider='midtrans' AND e.signature_valid
   AND e.process_result='requires_reconciliation_after_deadline'
   AND NOT EXISTS (SELECT 1 FROM public.payment_ledger l WHERE l.payment_attempt_id=a.id AND l.entry_type='payment');
END $$;
REVOKE ALL ON FUNCTION public.get_booking_late_payment_reviews(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_booking_late_payment_reviews(uuid[]) TO authenticated;