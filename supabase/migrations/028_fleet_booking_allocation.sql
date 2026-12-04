-- Allocation is independent of ACC. Only the Admin can reserve a named vehicle.
ALTER TABLE public.products ADD COLUMN fleet_vehicle_id uuid UNIQUE REFERENCES public.fleet_vehicles(id);
ALTER TABLE public.bookings ADD COLUMN fleet_demo_allowed boolean NOT NULL DEFAULT false;
CREATE TABLE public.fleet_booking_capacity (
 booking_id uuid NOT NULL REFERENCES public.bookings(id),
 vehicle_id uuid NOT NULL REFERENCES public.fleet_vehicles(id),
 PRIMARY KEY (booking_id,vehicle_id)
);
ALTER TABLE public.fleet_booking_capacity ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fleet_booking_capacity FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.fleet_write_booking_days(p_booking public.bookings) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE last_day date;
BEGIN
  last_day:=((p_booking.service_date + p_booking.start_time)
    + make_interval(mins=>greatest(p_booking.duration_minutes-1,0)))::date;
  PERFORM 1 FROM public.fleet_vehicles v WHERE v.id IN (
    SELECT vehicle_id FROM public.fleet_booking_units WHERE booking_id=p_booking.id
    UNION SELECT vehicle_id FROM public.fleet_booking_capacity WHERE booking_id=p_booking.id
  ) ORDER BY v.id FOR UPDATE;
  DELETE FROM public.fleet_calendar_days WHERE booking_id=p_booking.id;
  IF p_booking.status IN ('cancelled_by_admin','cancelled_by_buyer','refund_pending','refunded') THEN RETURN; END IF;
  IF (p_booking.service_date+p_booking.start_time) AT TIME ZONE 'Asia/Jakarta'<=now()
    OR EXISTS(SELECT 1 FROM public.blackout_dates d WHERE d.date BETWEEN p_booking.service_date AND last_day
              AND (d.product_id IS NULL OR d.product_id=p_booking.product_id))
  THEN RAISE EXCEPTION 'Fleet capacity unavailable'; END IF;
  INSERT INTO public.fleet_calendar_days(vehicle_id,service_date,kind,booking_id)
  SELECT a.vehicle_id,p_booking.service_date+n,'booking',p_booking.id
  FROM (SELECT booking_id,vehicle_id FROM public.fleet_booking_units WHERE booking_id=p_booking.id
    UNION SELECT booking_id,vehicle_id FROM public.fleet_booking_capacity WHERE booking_id=p_booking.id) a
  CROSS JOIN generate_series(0,last_day-p_booking.service_date) n
  WHERE a.booking_id=p_booking.id;
END $$;
REVOKE ALL ON FUNCTION public.fleet_write_booking_days(public.bookings) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.admin_assign_fleet(p_booking_id uuid,p_vehicles uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings; n integer; seats integer; cost bigint; direct_vehicle uuid;
BEGIN
  IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
  SELECT * INTO STRICT b FROM public.bookings WHERE id=p_booking_id FOR UPDATE;
  IF b.status NOT IN ('pending_review','approved','pending_payment','payment_received','confirmed')
    OR p_vehicles IS NULL OR cardinality(p_vehicles)<>b.num_units
    OR b.service_date<(now() AT TIME ZONE 'Asia/Jakarta')::date
    THEN RAISE EXCEPTION 'Booking cannot be assigned'; END IF;
  SELECT fleet_vehicle_id INTO direct_vehicle FROM public.products WHERE id=b.product_id;
  IF direct_vehicle IS NOT NULL AND p_vehicles IS DISTINCT FROM ARRAY[direct_vehicle]
  THEN RAISE EXCEPTION 'Direct rental must retain the selected vehicle'; END IF;
  PERFORM 1 FROM public.fleet_vehicles v WHERE v.id=ANY(p_vehicles) OR EXISTS (
    SELECT 1 FROM public.fleet_booking_units old WHERE old.booking_id=b.id AND old.vehicle_id=v.id
    UNION ALL SELECT 1 FROM public.fleet_booking_capacity old WHERE old.booking_id=b.id AND old.vehicle_id=v.id
  ) ORDER BY v.id FOR UPDATE;
  SELECT count(*),sum((v.published->>'seats')::integer),
    sum(coalesce(old.owner_base_price,(v.published->>'owner_base_price')::integer))
    INTO n,seats,cost FROM public.fleet_vehicles v
    LEFT JOIN public.fleet_booking_units old ON old.booking_id=b.id AND old.vehicle_id=v.id
    WHERE v.id=ANY(p_vehicles) AND v.published IS NOT NULL AND (NOT v.is_fixture OR b.fleet_demo_allowed)
    AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=v.owner_id AND p.account_status='active');
  IF n<>b.num_units OR seats<b.num_passengers OR cost>b.total_amount
    THEN RAISE EXCEPTION 'Vehicle capacity, count or cost incompatible'; END IF;

  DELETE FROM public.fleet_booking_units WHERE booking_id=b.id AND NOT (vehicle_id=ANY(p_vehicles));
  INSERT INTO public.fleet_booking_units(booking_id,vehicle_id,owner_id,owner_base_price,advertised_sale_price,vehicle_name)
  SELECT b.id,v.id,v.owner_id,(v.published->>'owner_base_price')::integer,
    (v.published->>'sale_price')::integer,v.published->>'name'
  FROM public.fleet_vehicles v WHERE v.id=ANY(p_vehicles)
  ON CONFLICT(booking_id,vehicle_id) DO NOTHING;
  DELETE FROM public.fleet_booking_capacity WHERE booking_id=b.id;
  PERFORM public.fleet_write_booking_days(b);
END $$;
REVOKE ALL ON FUNCTION public.admin_assign_fleet(uuid,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_assign_fleet(uuid,uuid[]) TO authenticated;

CREATE FUNCTION public.fleet_on_trip_update() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF (NEW.service_date IS DISTINCT FROM OLD.service_date OR NEW.start_time IS DISTINCT FROM OLD.start_time
     OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('cancelled_by_admin','cancelled_by_buyer','refund_pending','refunded')))
     AND (EXISTS (SELECT 1 FROM public.fleet_booking_units a WHERE a.booking_id=NEW.id)
          OR EXISTS (SELECT 1 FROM public.fleet_booking_capacity c WHERE c.booking_id=NEW.id))
  THEN PERFORM public.fleet_write_booking_days(NEW); END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.fleet_on_trip_update() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER fleet_sync_calendar AFTER UPDATE OF service_date,start_time,status ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.fleet_on_trip_update();

CREATE FUNCTION public.admin_reschedule_fleet_booking(p_id uuid,p_date date,p_time time,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.bookings; target_quota public.sales_quotas;
BEGIN
  IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
  SELECT * INTO STRICT b FROM public.bookings WHERE id=p_id FOR UPDATE;
  IF b.status NOT IN ('pending_review','approved','pending_payment','payment_received','confirmed')
    OR p_date IS NULL OR p_time IS NULL OR (p_date+p_time) AT TIME ZONE 'Asia/Jakarta' <= now()
    THEN RAISE EXCEPTION 'Invalid trip schedule'; END IF;
  IF p_date=b.service_date AND p_time=b.start_time THEN RETURN; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.fleet_booking_units a WHERE a.booking_id=b.id)
    AND NOT EXISTS(SELECT 1 FROM public.fleet_booking_capacity c WHERE c.booking_id=b.id)
    THEN RAISE EXCEPTION 'Assign a vehicle before moving the trip'; END IF;
  IF EXISTS(SELECT 1 FROM public.blackout_dates d WHERE d.date=p_date AND (d.product_id IS NULL OR d.product_id=b.product_id))
    THEN RAISE EXCEPTION 'Date closed'; END IF;
  IF p_date<>b.service_date THEN
    PERFORM 1 FROM public.sales_quotas q WHERE q.product_id=b.product_id
      AND q.date IN (b.service_date,p_date) ORDER BY q.date FOR UPDATE;
    SELECT * INTO target_quota FROM public.sales_quotas WHERE product_id=b.product_id AND date=p_date;
    IF FOUND AND target_quota.booked_units+b.num_units>target_quota.max_units THEN RAISE EXCEPTION 'Quota unavailable'; END IF;
    UPDATE public.sales_quotas SET booked_units=greatest(booked_units-b.num_units,0) WHERE product_id=b.product_id AND date=b.service_date;
    UPDATE public.sales_quotas SET booked_units=booked_units+b.num_units WHERE id=target_quota.id;
  END IF;
  UPDATE public.bookings SET service_date=p_date,start_time=p_time WHERE id=b.id;
  INSERT INTO public.booking_status_history(booking_id,old_status,new_status,changed_by,reason)
  VALUES (b.id,b.status,b.status,auth.uid(),left('Perubahan jadwal: '||coalesce(p_reason,''),1000));
END $$;
REVOKE ALL ON FUNCTION public.admin_reschedule_fleet_booking(uuid,date,time,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reschedule_fleet_booking(uuid,date,time,text) TO authenticated;
