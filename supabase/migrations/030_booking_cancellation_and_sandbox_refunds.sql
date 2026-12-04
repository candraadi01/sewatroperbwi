CREATE TABLE public.booking_cancellation_requests (
  booking_id uuid PRIMARY KEY REFERENCES public.bookings(id),
  buyer_id uuid NOT NULL REFERENCES public.profiles(id),
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
ALTER TABLE public.booking_cancellation_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_cancellation_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.booking_cancellation_requests TO authenticated;
CREATE POLICY cancellation_read ON public.booking_cancellation_requests FOR SELECT TO authenticated
 USING (buyer_id=auth.uid() OR public.fleet_actor_is('admin'));

CREATE FUNCTION public.request_booking_cancellation(p_id uuid,p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=auth.uid() AND account_status='active')
   THEN RAISE EXCEPTION 'Buyer required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT b FROM public.bookings WHERE id=p_id AND user_id=auth.uid() FOR UPDATE;
 IF b.status NOT IN ('pending_review','approved','pending_payment','payment_received','confirmed')
   OR (b.service_date+b.start_time) AT TIME ZONE 'Asia/Jakarta'<=now()
   OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Cancellation request unavailable'; END IF;
 INSERT INTO public.booking_cancellation_requests(booking_id,buyer_id,reason)
 VALUES(b.id,auth.uid(),trim(p_reason)) ON CONFLICT(booking_id) DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.request_booking_cancellation(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_booking_cancellation(uuid,text) TO authenticated;

CREATE FUNCTION public.review_booking_cancellation(p_id uuid,p_approve boolean,p_note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings;
BEGIN
 IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 IF p_approve IS NULL OR length(trim(coalesce(p_note,''))) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Review note required'; END IF;
 SELECT * INTO STRICT b FROM public.bookings WHERE id=p_id FOR UPDATE;
 PERFORM 1 FROM public.booking_cancellation_requests WHERE booking_id=p_id AND status='pending' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'No pending request'; END IF;
 IF p_approve THEN
   PERFORM public.set_booking_status(b.id,'cancelled_by_admin',p_note);
   IF EXISTS(SELECT 1 FROM public.payment_ledger WHERE booking_id=b.id AND entry_type='payment') THEN
     UPDATE public.bookings SET status='refund_pending' WHERE id=b.id;
     INSERT INTO public.booking_status_history(booking_id,old_status,new_status,changed_by,reason)
     VALUES(b.id,'cancelled_by_admin','refund_pending',auth.uid(),'Perlu peninjauan refund');
   END IF;
 END IF;
 UPDATE public.booking_cancellation_requests SET status=CASE WHEN p_approve THEN 'approved' ELSE 'rejected' END,
  admin_note=trim(p_note),reviewed_at=now() WHERE booking_id=p_id;
END $$;
REVOKE ALL ON FUNCTION public.review_booking_cancellation(uuid,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_booking_cancellation(uuid,boolean,text) TO authenticated;

-- A manual simulation records a refund against an existing Sandbox payment only.
CREATE FUNCTION public.record_sandbox_booking_refund(p_attempt uuid,p_amount integer,p_reason text,p_key uuid,p_close boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings; r public.refunds; credit integer; refunded bigint; booking_id_for_attempt uuid;
BEGIN
 IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 IF p_amount IS NULL OR p_amount<=0 OR p_key IS NULL OR p_close IS NULL OR length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 1000
   THEN RAISE EXCEPTION 'Refund details invalid'; END IF;
 SELECT p.booking_id INTO STRICT booking_id_for_attempt FROM public.payment_attempts p
 WHERE p.id=p_attempt AND p.snap_redirect_url ~ '^https://app[.]sandbox[.]midtrans[.]com/' AND p.status IN ('captured','settlement');
 SELECT * INTO STRICT b FROM public.bookings WHERE id=booking_id_for_attempt FOR UPDATE;
 SELECT * INTO r FROM public.refunds WHERE idempotency_key=p_key::text;
 IF FOUND THEN
   IF (r.payment_attempt_id,r.amount,r.reason) IS DISTINCT FROM (p_attempt,p_amount,trim(p_reason))
   THEN RAISE EXCEPTION 'Idempotency key conflict'; END IF;
   RETURN r.id;
 END IF;
 IF b.status NOT IN ('cancelled_by_admin','cancelled_by_buyer','refund_pending') THEN RAISE EXCEPTION 'Booking is not eligible for refund'; END IF;
 SELECT amount INTO STRICT credit FROM public.payment_ledger WHERE payment_attempt_id=p_attempt AND entry_type='payment' AND description='Midtrans verified';
 SELECT coalesce(sum(amount),0) INTO refunded FROM public.refunds
 WHERE payment_attempt_id=p_attempt AND status::text NOT IN ('failed','rejected','cancelled');
 IF refunded+p_amount>credit THEN RAISE EXCEPTION 'Refund exceeds payment'; END IF;
 INSERT INTO public.refunds(booking_id,payment_attempt_id,amount,reason,status,provider_response,requested_by,approved_by,idempotency_key)
 VALUES (b.id,p_attempt,p_amount,trim(p_reason),'succeeded',jsonb_build_object('simulated',true),auth.uid(),auth.uid(),p_key::text)
 RETURNING * INTO r;
 INSERT INTO public.payment_ledger(booking_id,payment_attempt_id,refund_id,entry_type,amount,balance_after,description)
 VALUES (b.id,p_attempt,r.id,'refund',-p_amount,
   (SELECT coalesce(sum(amount),0) FROM public.payment_ledger WHERE booking_id=b.id)-p_amount,'Sandbox manual refund simulation');
 IF p_close THEN
   UPDATE public.bookings SET status='refunded' WHERE id=b.id;
   INSERT INTO public.booking_status_history(booking_id,old_status,new_status,changed_by,reason)
   VALUES(b.id,b.status,'refunded',auth.uid(),'Refund simulasi selesai');
 ELSIF b.status<>'refund_pending' THEN
   UPDATE public.bookings SET status='refund_pending' WHERE id=b.id;
 END IF;
 RETURN r.id;
END $$;
REVOKE ALL ON FUNCTION public.record_sandbox_booking_refund(uuid,integer,text,uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_sandbox_booking_refund(uuid,integer,text,uuid,boolean) TO authenticated;
