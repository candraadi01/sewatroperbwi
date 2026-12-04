CREATE TABLE public.fleet_package_vehicles (
 product_id uuid NOT NULL REFERENCES public.products(id),
 vehicle_id uuid NOT NULL REFERENCES public.fleet_vehicles(id),
 PRIMARY KEY(product_id,vehicle_id)
);
ALTER TABLE public.fleet_package_vehicles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fleet_package_vehicles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_package_vehicles TO authenticated;
CREATE POLICY fleet_package_links_admin ON public.fleet_package_vehicles FOR SELECT TO authenticated USING(public.fleet_actor_is('admin'));

CREATE FUNCTION public.admin_set_fleet_package_vehicles(p_product uuid,p_vehicles uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.products p WHERE p.id=p_product AND p.fleet_vehicle_id IS NULL FOR UPDATE;
 IF NOT FOUND OR p_vehicles IS NULL THEN RAISE EXCEPTION 'Package not found'; END IF;
 IF EXISTS(SELECT 1 FROM unnest(p_vehicles) AS input(vehicle_id) LEFT JOIN public.fleet_vehicles v ON v.id=input.vehicle_id WHERE v.id IS NULL OR v.published IS NULL)
  THEN RAISE EXCEPTION 'Vehicle must be published'; END IF;
 DELETE FROM public.fleet_package_vehicles WHERE product_id=p_product AND NOT(vehicle_id=ANY(p_vehicles));
 INSERT INTO public.fleet_package_vehicles(product_id,vehicle_id)
 SELECT p_product,v FROM unnest(p_vehicles) v ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION public.admin_set_fleet_package_vehicles(uuid,uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_fleet_package_vehicles(uuid,uuid[]) TO authenticated;

-- An open booking without a known vehicle can overlap any real vehicle.
CREATE FUNCTION public.has_unassigned_fleet_trip(p_first date,p_last date,p_exclude uuid DEFAULT NULL)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.bookings b
   WHERE b.id IS DISTINCT FROM p_exclude
   AND NOT b.fleet_demo_allowed
   AND b.status IN ('pending_review','approved','pending_payment','payment_received','confirmed','in_progress')
   AND b.service_date<=p_last
   AND ((b.service_date+b.start_time)+make_interval(mins=>greatest(b.duration_minutes-1,0)))::date>=p_first
   AND NOT EXISTS(SELECT 1 FROM public.fleet_calendar_days d WHERE d.booking_id=b.id))
$$;
REVOKE ALL ON FUNCTION public.has_unassigned_fleet_trip(date,date,uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.fleet_product_open_units(p_product uuid,p_date date,p_start time,p_passengers integer DEFAULT 1,p_include_fixture boolean DEFAULT false)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH product AS (
  SELECT p.id,p.fleet_vehicle_id,
   ((p_date+p_start)+make_interval(mins=>greatest(coalesce(p.duration_minutes,1)-1,0)))::date AS last_day
  FROM public.products p WHERE p.id=p_product AND p.status='active' AND p.is_owner_approved AND NOT p.is_sample_data
  AND (p_date+p_start) AT TIME ZONE 'Asia/Jakarta'>now()
 ), free AS (
  SELECT count(*)::integer n FROM product p JOIN public.fleet_vehicles v ON v.id=p.fleet_vehicle_id
    OR EXISTS(SELECT 1 FROM public.fleet_package_vehicles l WHERE l.product_id=p.id AND l.vehicle_id=v.id)
  WHERE NOT EXISTS (SELECT 1 FROM public.blackout_dates b WHERE b.date BETWEEN p_date AND p.last_day AND (b.product_id IS NULL OR b.product_id=p.id)) AND v.published IS NOT NULL AND (NOT v.is_fixture OR p_include_fixture) AND (v.published->>'seats')::integer>=p_passengers
    AND (v.is_fixture OR NOT public.has_unassigned_fleet_trip(p_date,p.last_day))
    AND EXISTS(SELECT 1 FROM public.profiles o WHERE o.id=v.owner_id AND o.account_status='active')
    AND NOT EXISTS(SELECT 1 FROM public.fleet_calendar_days d WHERE d.vehicle_id=v.id AND d.service_date BETWEEN p_date AND p.last_day)
 )
 SELECT least(n,coalesce(
   (SELECT min(greatest(q.max_units-q.booked_units,0)) FROM public.sales_quotas q WHERE q.product_id=p_product AND q.date=p_date),n))
 FROM free
$$;
REVOKE ALL ON FUNCTION public.fleet_product_open_units(uuid,date,time,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fleet_product_open_units(uuid,date,time,integer,boolean) TO anon, authenticated;

CREATE FUNCTION public.fleet_product_calendar(p_product uuid,p_start date,p_end date,p_include_fixture boolean DEFAULT false)
RETURNS TABLE(service_date date, available_units integer, needs_confirmation boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE departure time; manual_package boolean;
BEGIN
 IF p_start IS NULL OR p_end IS NULL OR p_start>p_end OR p_end-p_start>90 THEN RETURN; END IF;
 SELECT substring(default_start_time::text FROM '^((?:[01][0-9]|2[0-3]):[0-5][0-9])')::time, p.fleet_vehicle_id IS NULL AND NOT EXISTS(SELECT 1 FROM public.fleet_package_vehicles l JOIN public.fleet_vehicles v ON v.id=l.vehicle_id WHERE l.product_id=p.id AND (NOT v.is_fixture OR p_include_fixture))
 INTO departure,manual_package FROM public.products p WHERE p.id=p_product AND p.status='active' AND p.is_owner_approved AND NOT p.is_sample_data;
 IF NOT FOUND THEN RETURN; END IF;
 RETURN QUERY SELECT p_start+n,
   public.fleet_product_open_units(p_product,p_start+n,coalesce(departure,'08:00'::time),1,p_include_fixture),
   manual_package AND NOT EXISTS(SELECT 1 FROM public.blackout_dates d
     WHERE d.date=p_start+n AND (d.product_id IS NULL OR d.product_id=p_product))
 FROM generate_series(0,p_end-p_start) n;
END $$;
REVOKE ALL ON FUNCTION public.fleet_product_calendar(uuid,date,date,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fleet_product_calendar(uuid,date,date,boolean) TO anon, authenticated;

-- Hold package capacity without assigning a vehicle to the trip or creating Owner earnings.
CREATE FUNCTION public.reserve_package_fleet(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; b public.bookings; existing_id uuid; last_day date; placed integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended(p->>'idempotency_key',0));
 SELECT id INTO existing_id FROM public.bookings WHERE idempotency_key=(p->>'idempotency_key')::uuid;
 result:=public.reserve_booking(p);
 IF existing_id IS NOT NULL THEN RETURN result; END IF;

 SELECT * INTO STRICT b FROM public.bookings WHERE id=(result->'booking'->>'id')::uuid;
 last_day:=((b.service_date+b.start_time)+make_interval(mins=>greatest(b.duration_minutes-1,0)))::date;
 IF EXISTS(SELECT 1 FROM public.blackout_dates d WHERE d.date BETWEEN b.service_date AND last_day
   AND (d.product_id IS NULL OR d.product_id=b.product_id)) THEN RAISE EXCEPTION 'Fleet capacity unavailable'; END IF;

 -- A package without Admin mappings follows the existing manual review flow.
 IF NOT EXISTS(SELECT 1 FROM public.fleet_package_vehicles l JOIN public.fleet_vehicles v ON v.id=l.vehicle_id
   WHERE l.product_id=b.product_id AND (NOT v.is_fixture OR (p->>'payment_environment'='sandbox' AND p->>'fleet_demo_allowed'='true')))
 THEN RETURN result; END IF;
 PERFORM 1 FROM public.fleet_vehicles v
 JOIN public.fleet_package_vehicles l ON l.vehicle_id=v.id AND l.product_id=b.product_id
 ORDER BY v.id FOR UPDATE OF v;
 INSERT INTO public.fleet_booking_capacity(booking_id,vehicle_id)
 SELECT b.id,v.id FROM public.fleet_vehicles v
 JOIN public.fleet_package_vehicles l ON l.vehicle_id=v.id AND l.product_id=b.product_id
 WHERE v.published IS NOT NULL
   AND (NOT v.is_fixture OR (p->>'payment_environment'='sandbox' AND p->>'fleet_demo_allowed'='true'))
   AND (v.is_fixture OR NOT public.has_unassigned_fleet_trip(b.service_date,last_day,b.id))
   AND (v.published->>'seats')::integer >= ceil(b.num_passengers::numeric/b.num_units)
   AND EXISTS(SELECT 1 FROM public.profiles o WHERE o.id=v.owner_id AND o.account_status='active')
   AND NOT EXISTS(SELECT 1 FROM public.fleet_calendar_days d WHERE d.vehicle_id=v.id
      AND d.service_date BETWEEN b.service_date AND last_day)
 ORDER BY v.id LIMIT b.num_units;
 GET DIAGNOSTICS placed = ROW_COUNT;
  IF p->>'payment_environment'='sandbox' AND p->>'fleet_demo_allowed'='true' THEN
   UPDATE public.bookings SET fleet_demo_allowed=true WHERE id=b.id;
 END IF;
 IF placed<>b.num_units THEN RAISE EXCEPTION 'Fleet capacity unavailable'; END IF;
 PERFORM public.fleet_write_booking_days(b);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.reserve_package_fleet(jsonb) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.check_fleet_before_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE departure_last_day date; expected_days integer; current_days integer;
BEGIN
 IF OLD.status<>'pending_review' OR NEW.status<>'approved' THEN RETURN NEW; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.fleet_calendar_days WHERE booking_id=NEW.id) THEN
   -- Historical bookings can still use the established manual verification.
   RETURN NEW;
 END IF;
 PERFORM 1 FROM public.fleet_vehicles v
 WHERE v.id IN (SELECT vehicle_id FROM public.fleet_calendar_days WHERE booking_id=NEW.id)
 ORDER BY v.id FOR UPDATE;
 departure_last_day:=((NEW.service_date+NEW.start_time)+make_interval(mins=>greatest(NEW.duration_minutes-1,0)))::date;
 IF (NEW.service_date+NEW.start_time) AT TIME ZONE 'Asia/Jakarta'<=now()
  OR EXISTS(SELECT 1 FROM public.blackout_dates b WHERE b.date BETWEEN NEW.service_date AND departure_last_day
    AND (b.product_id IS NULL OR b.product_id=NEW.product_id))
 THEN RAISE EXCEPTION 'Fleet capacity unavailable'; END IF;
 expected_days:=NEW.num_units*(departure_last_day-NEW.service_date+1);
 SELECT count(*) INTO current_days FROM public.fleet_calendar_days d
 JOIN public.fleet_vehicles v ON v.id=d.vehicle_id
 JOIN public.profiles o ON o.id=v.owner_id AND o.account_status='active'
 WHERE d.booking_id=NEW.id AND d.service_date BETWEEN NEW.service_date AND departure_last_day AND v.published IS NOT NULL;
 IF current_days<>expected_days THEN RAISE EXCEPTION 'Fleet capacity unavailable'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.check_fleet_before_approval() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER fleet_validate_calendar_before_approval BEFORE UPDATE OF status ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.check_fleet_before_approval();

CREATE FUNCTION public.reserve_fleet_aware_booking(p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE vehicle_id uuid; selected_vehicle public.fleet_vehicles; result jsonb; b public.bookings; base integer; sale integer;
BEGIN
 SELECT pdt.fleet_vehicle_id INTO vehicle_id FROM public.products pdt WHERE pdt.id=(p->>'product_id')::uuid;
 IF vehicle_id IS NULL THEN RETURN public.reserve_package_fleet(p); END IF;

 -- Publication and calendar operations take the same vehicle lock before changing availability.
 SELECT * INTO STRICT selected_vehicle FROM public.fleet_vehicles WHERE id=vehicle_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM public.bookings WHERE idempotency_key=(p->>'idempotency_key')::uuid)
   THEN RETURN public.reserve_booking(p); END IF;
 IF selected_vehicle.published IS NULL OR (p->>'num_units')::integer<>1
   OR (selected_vehicle.is_fixture AND ((p->>'payment_environment') IS DISTINCT FROM 'sandbox' OR (p->>'fleet_demo_allowed') IS DISTINCT FROM 'true'))
   OR NOT EXISTS(SELECT 1 FROM public.profiles pr WHERE pr.id=selected_vehicle.owner_id AND pr.account_status='active')
   THEN RAISE EXCEPTION 'Vehicle is unavailable'; END IF;
 base:=(selected_vehicle.published->>'owner_base_price')::integer;
 sale:=(selected_vehicle.published->>'sale_price')::integer;
 IF sale IS DISTINCT FROM (p->>'base_price')::integer OR (p->>'total_amount')::integer<base
   OR (p->>'num_passengers')::integer>(selected_vehicle.published->>'seats')::integer
   THEN RAISE EXCEPTION 'Vehicle price or capacity changed'; END IF;
 result:=public.reserve_booking(p);
 SELECT * INTO STRICT b FROM public.bookings WHERE id=(result->'booking'->>'id')::uuid;
 IF EXISTS(SELECT 1 FROM public.blackout_dates d WHERE d.date BETWEEN b.service_date
   AND ((b.service_date+b.start_time)+make_interval(mins=>greatest(b.duration_minutes-1,0)))::date
   AND (d.product_id IS NULL OR d.product_id=b.product_id)) THEN RAISE EXCEPTION 'Fleet capacity unavailable'; END IF;
 IF NOT selected_vehicle.is_fixture AND public.has_unassigned_fleet_trip(b.service_date,
   ((b.service_date+b.start_time)+make_interval(mins=>greatest(b.duration_minutes-1,0)))::date,b.id)
 THEN RAISE EXCEPTION 'Fleet capacity unavailable'; END IF;
 IF selected_vehicle.is_fixture THEN UPDATE public.bookings SET fleet_demo_allowed=true WHERE id=b.id; END IF;
 INSERT INTO public.fleet_booking_units(booking_id,vehicle_id,owner_id,owner_base_price,advertised_sale_price,vehicle_name)
 VALUES(b.id,selected_vehicle.id,selected_vehicle.owner_id,base,sale,selected_vehicle.published->>'name');
 PERFORM public.fleet_write_booking_days(b);
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.reserve_fleet_aware_booking(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_fleet_aware_booking(jsonb) TO service_role;

CREATE OR REPLACE FUNCTION public.public_fleet_catalog(p_date date DEFAULT NULL,p_passengers integer DEFAULT NULL,p_include_fixture boolean DEFAULT false)
RETURNS TABLE(id uuid,name text,model text,photo text,description text,facilities text,seats integer,sale_price integer,is_fixture boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT v.id,v.published->>'name',v.published->>'model',v.published->>'photo',v.published->>'description',
   v.published->>'facilities',(v.published->>'seats')::integer,(v.published->>'sale_price')::integer,v.is_fixture
 FROM public.fleet_vehicles v JOIN public.products p ON p.fleet_vehicle_id=v.id AND p.status='active'
 WHERE v.published IS NOT NULL AND (NOT v.is_fixture OR p_include_fixture)
 AND EXISTS(SELECT 1 FROM public.profiles o WHERE o.id=v.owner_id AND o.account_status='active')
 AND (p_passengers IS NULL OR (v.published->>'seats')::integer>=p_passengers)
 AND (p_date IS NULL OR public.fleet_product_open_units(p.id,p_date,
   coalesce(substring(p.default_start_time::text FROM '^((?:[01][0-9]|2[0-3]):[0-5][0-9])')::time,'08:00'::time),
   coalesce(p_passengers,1),p_include_fixture)>0)
 ORDER BY v.published->>'name'
$$;