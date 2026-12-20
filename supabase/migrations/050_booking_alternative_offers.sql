-- Alternative offers retain the original quoted package, price and participant count.
CREATE TABLE public.booking_alternative_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  offered_by uuid NOT NULL REFERENCES public.profiles(id),
  service_date date NOT NULL, start_time time NOT NULL,
  vehicle_ids uuid[] NOT NULL, vehicle_names text[] NOT NULL,
  reason text NOT NULL, payment_hours integer NOT NULL CHECK (payment_hours BETWEEN 1 AND 720),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','superseded')),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL
);
CREATE UNIQUE INDEX booking_alternative_pending ON public.booking_alternative_offers(booking_id) WHERE status='pending';
ALTER TABLE public.booking_alternative_offers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_alternative_offers FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.booking_alternative_offers TO authenticated;
CREATE POLICY booking_alternative_read ON public.booking_alternative_offers FOR SELECT TO authenticated USING (
  public.fleet_actor_is('admin') OR (public.fleet_actor_is('buyer') AND EXISTS (SELECT 1 FROM public.bookings b WHERE b.id=booking_id AND b.user_id=auth.uid()))
);

CREATE FUNCTION public.booking_alternative_candidates(p_booking public.bookings,p_date date,p_time time)
RETURNS TABLE(id uuid,name text,seats integer,base integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT v.id,v.published->>'name',(v.published->>'seats')::integer,(v.published->>'owner_base_price')::integer
  FROM public.fleet_vehicles v JOIN public.products p ON p.id=(p_booking).product_id
  CROSS JOIN LATERAL (SELECT ((p_date+p_time)+make_interval(mins=>greatest((p_booking).duration_minutes-1,0)))::date AS last_day) d
  WHERE (p_booking).status='pending_review' AND (p_booking).amount_paid=0
    AND (p_date+p_time) AT TIME ZONE 'Asia/Jakarta'>now()
    AND v.published IS NOT NULL AND (NOT v.is_fixture OR (p_booking).fleet_demo_allowed)
    AND (p.fleet_vehicle_id IS NULL OR p.fleet_vehicle_id=v.id)
    AND (p.fleet_vehicle_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM public.fleet_package_vehicles l WHERE l.product_id=p.id)
      OR EXISTS(SELECT 1 FROM public.fleet_package_vehicles l WHERE l.product_id=p.id AND l.vehicle_id=v.id))
    AND EXISTS(SELECT 1 FROM public.profiles o WHERE o.id=v.owner_id AND o.account_status='active')
    AND NOT EXISTS(SELECT 1 FROM public.blackout_dates x WHERE x.date BETWEEN p_date AND d.last_day AND (x.product_id IS NULL OR x.product_id=p.id))
    AND NOT EXISTS(SELECT 1 FROM public.sales_quotas q WHERE q.product_id=p.id AND q.date=p_date AND q.booked_units + CASE WHEN p_date=(p_booking).service_date THEN 0 ELSE (p_booking).num_units END > q.max_units)
    AND (v.is_fixture OR NOT public.has_unassigned_fleet_trip(p_date,d.last_day,(p_booking).id))
    AND NOT EXISTS(SELECT 1 FROM public.fleet_calendar_days x WHERE x.vehicle_id=v.id AND x.service_date BETWEEN p_date AND d.last_day AND x.booking_id IS DISTINCT FROM (p_booking).id)
  ORDER BY v.published->>'name',v.id;
$$;
REVOKE ALL ON FUNCTION public.booking_alternative_candidates(public.bookings,date,time) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.admin_booking_alternative_candidates(p_id uuid,p_date date,p_time time)
RETURNS TABLE(id uuid,name text,seats integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings;
BEGIN
  IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required'; END IF;
  SELECT * INTO STRICT b FROM public.bookings WHERE bookings.id=p_id;
  RETURN QUERY SELECT c.id,c.name,c.seats FROM public.booking_alternative_candidates(b,p_date,p_time) c;
END $$;
REVOKE ALL ON FUNCTION public.admin_booking_alternative_candidates(uuid,date,time) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_booking_alternative_candidates(uuid,date,time) TO authenticated;

CREATE FUNCTION public.admin_offer_booking_alternative(p_id uuid,p_date date,p_time time,p_vehicles uuid[],p_reason text,p_hours integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings; names text[]; n integer; seats integer; cost bigint; offer_id uuid;
BEGIN
  IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required'; END IF;
  SELECT * INTO STRICT b FROM public.bookings WHERE id=p_id FOR UPDATE;
  IF b.status<>'pending_review' OR b.amount_paid<>0 OR p_hours IS NULL OR p_hours NOT BETWEEN 1 AND 720
    OR p_vehicles IS NULL OR cardinality(p_vehicles)<>b.num_units OR nullif(trim(p_reason),'') IS NULL OR length(p_reason)>1000
    THEN RAISE EXCEPTION 'Invalid offer'; END IF;
  SELECT count(*),sum(c.seats),sum(c.base),array_agg(c.name ORDER BY c.id) INTO n,seats,cost,names
    FROM public.booking_alternative_candidates(b,p_date,p_time) c WHERE c.id=ANY(p_vehicles);
  IF n<>b.num_units OR seats<b.num_passengers OR cost>b.total_amount THEN RAISE EXCEPTION 'Fleet unavailable'; END IF;
  UPDATE public.booking_alternative_offers SET status='superseded' WHERE booking_id=b.id AND status='pending';
  INSERT INTO public.booking_alternative_offers(booking_id,offered_by,service_date,start_time,vehicle_ids,vehicle_names,reason,payment_hours,expires_at)
  VALUES(b.id,auth.uid(),p_date,p_time,p_vehicles,names,trim(p_reason),p_hours,least(now()+interval '24 hours',(p_date+p_time) AT TIME ZONE 'Asia/Jakarta')) RETURNING id INTO offer_id;
  INSERT INTO public.notification_outbox(recipient_id,channel,subject,body)
  VALUES(b.user_id,'in_app','Tawaran alternatif '||b.booking_code,'Admin menawarkan jadwal dan armada alternatif. Buka pesanan untuk memilih tanggapan.');
  INSERT INTO public.transactional_email_outbox(event_key,recipient_id,recipient_role,setting_key,subject,body,target_path)
  SELECT 'booking:'||b.id||':offer:'||offer_id,b.user_id,'buyer','buyer_booking','Tawaran alternatif '||b.booking_code,
    'Admin menawarkan jadwal '||to_char(p_date,'DD/MM/YYYY')||' pukul '||to_char(p_time,'HH24:MI')||' WIB. Armada: '||array_to_string(names,', ')||'. Buka pesanan untuk menerima atau menolak tawaran. Harga tetap sesuai tagihan awal.', '/pesanan/'||b.booking_code
  WHERE EXISTS(SELECT 1 FROM public.email_notification_settings WHERE setting_key='buyer_booking' AND enabled)
    AND EXISTS(SELECT 1 FROM public.email_notification_settings WHERE setting_key='all' AND enabled);
END $$;
REVOKE ALL ON FUNCTION public.admin_offer_booking_alternative(uuid,date,time,uuid[],text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.admin_offer_booking_alternative(uuid,date,time,uuid[],text,integer) TO authenticated;

CREATE FUNCTION public.buyer_respond_booking_alternative(p_offer uuid,p_accept boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings; o public.booking_alternative_offers; n integer; seats integer; cost bigint; deadline timestamptz;
BEGIN
  IF NOT public.fleet_actor_is('buyer') OR p_accept IS NULL THEN RAISE EXCEPTION 'Buyer required'; END IF;
  SELECT * INTO STRICT b FROM public.bookings WHERE id=(SELECT booking_id FROM public.booking_alternative_offers WHERE id=p_offer) AND user_id=auth.uid() FOR UPDATE;
  SELECT * INTO STRICT o FROM public.booking_alternative_offers WHERE id=p_offer FOR UPDATE;
  IF o.status='accepted' AND p_accept AND b.status='approved' THEN RETURN; END IF;
  IF b.status<>'pending_review' OR b.amount_paid<>0 OR o.status<>'pending' OR o.expires_at<=now() THEN RAISE EXCEPTION 'Offer expired or changed'; END IF;
  IF NOT p_accept THEN
    UPDATE public.booking_alternative_offers SET status='declined' WHERE id=o.id;
    INSERT INTO public.notification_outbox(recipient_id,channel,subject,body) VALUES(o.offered_by,'in_app','Tawaran ditolak '||b.booking_code,'Buyer menolak tawaran alternatif.');
    RETURN;
  END IF;
  IF NOT public.fleet_actor_is('buyer') OR NOT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=o.offered_by AND role='admin')
    OR NOT EXISTS(SELECT 1 FROM public.profiles WHERE id=o.offered_by AND account_status='active') THEN RAISE EXCEPTION 'Offer no longer valid'; END IF;
  PERFORM 1 FROM public.fleet_vehicles v WHERE v.id=ANY(o.vehicle_ids) OR v.id IN (SELECT vehicle_id FROM public.fleet_calendar_days WHERE booking_id=b.id) ORDER BY v.id FOR UPDATE;
  PERFORM 1 FROM public.sales_quotas q WHERE q.product_id=b.product_id AND q.date IN (b.service_date,o.service_date) ORDER BY q.date FOR UPDATE;
  SELECT count(*),sum(c.seats),sum(c.base) INTO n,seats,cost FROM public.booking_alternative_candidates(b,o.service_date,o.start_time) c WHERE c.id=ANY(o.vehicle_ids);
  IF n<>b.num_units OR seats<b.num_passengers OR cost>b.total_amount THEN RAISE EXCEPTION 'Fleet unavailable'; END IF;
  IF o.service_date<>b.service_date THEN
    UPDATE public.sales_quotas SET booked_units=greatest(0,booked_units-b.num_units) WHERE product_id=b.product_id AND date=b.service_date;
    UPDATE public.sales_quotas SET booked_units=booked_units+b.num_units WHERE product_id=b.product_id AND date=o.service_date;
  END IF;
  DELETE FROM public.fleet_calendar_days WHERE booking_id=b.id;
  DELETE FROM public.fleet_booking_capacity WHERE booking_id=b.id;
  DELETE FROM public.fleet_booking_units WHERE booking_id=b.id;
  UPDATE public.bookings SET service_date=o.service_date,start_time=o.start_time WHERE id=b.id RETURNING * INTO b;
  INSERT INTO public.fleet_booking_units(booking_id,vehicle_id,owner_id,owner_base_price,advertised_sale_price,vehicle_name)
    SELECT b.id,v.id,v.owner_id,(v.published->>'owner_base_price')::integer,(v.published->>'sale_price')::integer,v.published->>'name' FROM public.fleet_vehicles v WHERE v.id=ANY(o.vehicle_ids);
  PERFORM public.fleet_write_booking_days(b);
  deadline:=least(now()+make_interval(hours=>o.payment_hours),(o.service_date+o.start_time) AT TIME ZONE 'Asia/Jakarta');
  INSERT INTO public.payment_attempts(booking_id,midtrans_order_id,purpose,expected_amount,idempotency_key,expires_at)
    VALUES(b.id,b.booking_code||'-1',b.payment_choice,CASE WHEN b.payment_choice='dp' THEN b.dp_amount ELSE b.total_amount END,b.idempotency_key::text,deadline);
  UPDATE public.bookings SET status='approved',approved_at=now(),approved_by=o.offered_by,approval_expires_at=deadline WHERE id=b.id;
  INSERT INTO public.booking_status_history(booking_id,old_status,new_status,changed_by,reason)
    VALUES(b.id,'pending_review','approved',auth.uid(),'Tawaran alternatif Admin diterima. Silakan lanjutkan pembayaran.');
  UPDATE public.booking_alternative_offers SET status='accepted' WHERE id=o.id;
  INSERT INTO public.notification_outbox(recipient_id,channel,subject,body) VALUES(o.offered_by,'in_app','Tawaran diterima '||b.booking_code,'Buyer menyetujui tawaran alternatif. Pesanan siap dibayar.');
END $$;
REVOKE ALL ON FUNCTION public.buyer_respond_booking_alternative(uuid,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.buyer_respond_booking_alternative(uuid,boolean) TO authenticated;
