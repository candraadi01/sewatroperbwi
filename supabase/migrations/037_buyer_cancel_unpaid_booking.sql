CREATE OR REPLACE FUNCTION public.request_booking_cancellation(p_id uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  b public.bookings;
  reason_text text := trim(coalesce(p_reason, ''));
  can_cancel_now boolean;
BEGIN
  IF NOT public.fleet_actor_is('buyer') THEN
    RAISE EXCEPTION 'Buyer required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO b FROM public.bookings WHERE id = p_id AND user_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Booking unavailable' USING ERRCODE = '42501'; END IF;
  IF b.status = 'cancelled_by_buyer' THEN RETURN; END IF;
  IF b.status NOT IN ('pending_review','approved','pending_payment','payment_received','confirmed')
     OR (b.service_date + b.start_time) AT TIME ZONE 'Asia/Jakarta' <= now()
     OR length(reason_text) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Cancellation request unavailable';
  END IF;

  can_cancel_now := b.status IN ('pending_review','approved','pending_payment','confirmed')
    AND coalesce(b.amount_paid, 0) = 0
    AND NOT EXISTS (SELECT 1 FROM public.payment_ledger
      WHERE booking_id = b.id AND entry_type = 'payment')
    AND NOT EXISTS (SELECT 1 FROM public.payment_attempts
      WHERE booking_id = b.id AND (coalesce(paid_amount, 0) > 0 OR status IN ('captured','settlement')));

  INSERT INTO public.booking_cancellation_requests AS request
    (booking_id, buyer_id, reason, status, reviewed_at)
  VALUES (b.id, auth.uid(), reason_text, CASE WHEN can_cancel_now THEN 'approved' ELSE 'pending' END,
    CASE WHEN can_cancel_now THEN now() ELSE NULL END)
  ON CONFLICT (booking_id) DO UPDATE SET reason = EXCLUDED.reason, status = EXCLUDED.status,
    reviewed_at = EXCLUDED.reviewed_at, admin_note = NULL, created_at = now()
  WHERE request.status = 'rejected' OR can_cancel_now;

  IF can_cancel_now THEN
    UPDATE public.bookings SET status = 'cancelled_by_buyer' WHERE id = b.id;
    UPDATE public.sales_quotas SET booked_units = greatest(0, booked_units - b.num_units)
      WHERE product_id = b.product_id AND date = b.service_date;
    INSERT INTO public.booking_status_history (booking_id, old_status, new_status, changed_by, reason)
    VALUES (b.id, b.status, 'cancelled_by_buyer', auth.uid(), reason_text);
  END IF;
END;
$$;
