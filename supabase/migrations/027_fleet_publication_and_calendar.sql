-- Additive fleet registry. Keep the approved snapshot online while edits are reviewed.
CREATE TABLE public.fleet_vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  draft jsonb NOT NULL,
  publication_status text NOT NULL DEFAULT 'draft' CHECK (publication_status IN ('draft','pending','published','rejected','inactive')),
  published jsonb,
  rejection_reason text,
  is_fixture boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fleet_vehicles_owner_idx ON public.fleet_vehicles(owner_id);
ALTER TABLE public.fleet_vehicles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fleet_vehicles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_vehicles TO authenticated;

CREATE FUNCTION public.fleet_actor_is(p_role public.app_role) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
    WHERE p.id=auth.uid() AND p.account_status='active' AND r.role=p_role)
$$;
REVOKE ALL ON FUNCTION public.fleet_actor_is(public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fleet_actor_is(public.app_role) TO authenticated;
CREATE POLICY fleet_vehicle_read ON public.fleet_vehicles FOR SELECT TO authenticated
  USING (public.fleet_actor_is('admin') OR (owner_id=auth.uid() AND public.fleet_actor_is('owner')));

CREATE TABLE public.fleet_booking_units (
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  vehicle_id uuid NOT NULL REFERENCES public.fleet_vehicles(id),
  owner_id uuid NOT NULL REFERENCES public.profiles(id),
  owner_base_price integer NOT NULL CHECK (owner_base_price>0),
  advertised_sale_price integer NOT NULL CHECK (advertised_sale_price>=owner_base_price),
  vehicle_name text NOT NULL,
  PRIMARY KEY (booking_id,vehicle_id)
);
CREATE INDEX fleet_booking_units_owner_idx ON public.fleet_booking_units(owner_id,booking_id);
ALTER TABLE public.fleet_booking_units ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fleet_booking_units FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_booking_units TO authenticated;
CREATE POLICY fleet_assignment_read ON public.fleet_booking_units FOR SELECT TO authenticated
  USING (public.fleet_actor_is('admin') OR (owner_id=auth.uid() AND public.fleet_actor_is('owner')));

CREATE TABLE public.fleet_calendar_days (
  vehicle_id uuid NOT NULL REFERENCES public.fleet_vehicles(id),
  service_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('offline','personal','maintenance','booking')),
  booking_id uuid REFERENCES public.bookings(id),
  note text NOT NULL DEFAULT '',
  PRIMARY KEY (vehicle_id,service_date),
  CHECK ((kind='booking')=(booking_id IS NOT NULL))
);
CREATE INDEX fleet_calendar_booking_idx ON public.fleet_calendar_days(booking_id) WHERE booking_id IS NOT NULL;
ALTER TABLE public.fleet_calendar_days ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fleet_calendar_days FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fleet_calendar_days TO authenticated;
CREATE POLICY fleet_days_read ON public.fleet_calendar_days FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.fleet_vehicles v WHERE v.id=vehicle_id));

-- Keep the accepted field set explicit. Never copy draft JSON directly into the public view.
CREATE FUNCTION public.fleet_draft(p jsonb, p_base integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE
  seats integer := (p->>'seats')::integer;
  photo text := trim(p->>'photo');
  rental_hours integer := (p->>'rental_hours')::integer;
  driver_included boolean := (p->>'driver_included')::boolean;
BEGIN
  IF rental_hours IS NULL OR rental_hours NOT BETWEEN 1 AND 72 OR driver_included IS NULL
    OR p_base IS NULL OR p_base<1 OR seats IS NULL OR seats NOT BETWEEN 1 AND 20
    OR length(coalesce(trim(p->>'name'),'')) NOT BETWEEN 2 AND 100
    OR length(coalesce(trim(p->>'model'),'')) NOT BETWEEN 2 AND 100
    OR length(coalesce(trim(p->>'description'),'')) NOT BETWEEN 10 AND 2000
    OR length(coalesce(p->>'facilities',''))>800 OR length(coalesce(photo,'')) NOT BETWEEN 1 AND 500
    OR NOT (photo ~ '^/images/[[:alnum:]/_.-]+$' OR photo ~ '^https://[[:alnum:].-]+/[^[:space:]]+$')
  THEN RAISE EXCEPTION 'Invalid vehicle details'; END IF;
  RETURN jsonb_build_object('name',trim(p->>'name'),'model',trim(p->>'model'),'seats',seats,
    'photo',photo,'description',trim(p->>'description'),'facilities',trim(coalesce(p->>'facilities','')),
    'owner_base_price',p_base,'rental_hours',rental_hours,'driver_included',driver_included);
END $$;
REVOKE ALL ON FUNCTION public.fleet_draft(jsonb,integer) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.owner_save_fleet_vehicle(p_id uuid, p_details jsonb, p_submit boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; v_draft jsonb;
BEGIN
  IF NOT public.fleet_actor_is('owner') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
  v_draft:=public.fleet_draft(p_details,(p_details->>'owner_base_price')::integer);
  IF p_id IS NULL THEN
    INSERT INTO public.fleet_vehicles(owner_id,draft,publication_status)
    VALUES(auth.uid(),v_draft,CASE WHEN p_submit THEN 'pending' ELSE 'draft' END) RETURNING id INTO v_id;
  ELSE
    UPDATE public.fleet_vehicles SET draft=v_draft,
      publication_status=CASE WHEN p_submit THEN 'pending' ELSE 'draft' END,
      rejection_reason=NULL,updated_at=now()
    WHERE id=p_id AND owner_id=auth.uid() RETURNING id INTO v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle unavailable' USING ERRCODE='42501'; END IF;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.owner_save_fleet_vehicle(uuid,jsonb,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_save_fleet_vehicle(uuid,jsonb,boolean) TO authenticated;

CREATE FUNCTION public.admin_review_fleet_vehicle(p_id uuid,p_details jsonb,p_action text,p_sale integer,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.fleet_vehicles; details jsonb; base integer;
BEGIN
  IF NOT public.fleet_actor_is('admin') THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
  SELECT * INTO STRICT v FROM public.fleet_vehicles WHERE id=p_id FOR UPDATE;
  IF p_action='deactivate' THEN
    UPDATE public.fleet_vehicles SET publication_status='inactive',published=NULL,updated_at=now() WHERE id=p_id;
  ELSIF p_action='reject' AND v.publication_status='pending' THEN
    IF length(trim(coalesce(p_reason,''))) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Rejection reason required'; END IF;
    UPDATE public.fleet_vehicles SET publication_status='rejected',rejection_reason=trim(p_reason),updated_at=now() WHERE id=p_id;
  ELSIF (p_action='approve' AND v.publication_status='pending')
        OR (p_action='edit' AND v.publication_status='published') THEN
    base:=(v.draft->>'owner_base_price')::integer;
    IF p_sale IS NULL OR p_sale<base THEN RAISE EXCEPTION 'Sale price below owner agreement'; END IF;
    details:=public.fleet_draft(p_details,base);
    UPDATE public.fleet_vehicles SET draft=details,published=details||jsonb_build_object('sale_price',p_sale),
      publication_status='published',rejection_reason=NULL,updated_at=now() WHERE id=p_id;
  ELSE RAISE EXCEPTION 'Invalid publication transition';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.admin_review_fleet_vehicle(uuid,jsonb,text,integer,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_fleet_vehicle(uuid,jsonb,text,integer,text) TO authenticated;

CREATE FUNCTION public.public_fleet_catalog(p_date date DEFAULT NULL,p_passengers integer DEFAULT NULL,p_include_fixture boolean DEFAULT false)
RETURNS TABLE(id uuid,name text,model text,photo text,description text,facilities text,seats integer,sale_price integer,is_fixture boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT v.id,v.published->>'name',v.published->>'model',v.published->>'photo',v.published->>'description',
  v.published->>'facilities',(v.published->>'seats')::integer,(v.published->>'sale_price')::integer,v.is_fixture
 FROM public.fleet_vehicles v WHERE v.published IS NOT NULL AND (NOT v.is_fixture OR p_include_fixture)
 AND EXISTS(SELECT 1 FROM public.profiles p WHERE p.id=v.owner_id AND p.account_status='active')
 AND (p_passengers IS NULL OR (v.published->>'seats')::integer>=p_passengers)
 AND (p_date IS NULL OR NOT EXISTS(SELECT 1 FROM public.fleet_calendar_days d WHERE d.vehicle_id=v.id AND d.service_date=p_date))
 ORDER BY v.published->>'name'
$$;
REVOKE ALL ON FUNCTION public.public_fleet_catalog(date,integer,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_fleet_catalog(date,integer,boolean) TO anon, authenticated;

CREATE FUNCTION public.set_fleet_calendar_days(p_id uuid,p_start date,p_end date,p_kind text,p_note text DEFAULT '')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.fleet_vehicles;
BEGIN
  SELECT * INTO STRICT v FROM public.fleet_vehicles WHERE id=p_id FOR UPDATE;
  IF NOT (public.fleet_actor_is('admin') OR (public.fleet_actor_is('owner') AND v.owner_id=auth.uid()))
    THEN RAISE EXCEPTION 'Vehicle unavailable' USING ERRCODE='42501'; END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_start>p_end OR p_end-p_start>90
    OR p_start<(now() AT TIME ZONE 'Asia/Jakarta')::date
    OR p_kind IS NULL OR p_kind NOT IN ('available','offline','personal','maintenance')
    THEN RAISE EXCEPTION 'Invalid calendar range'; END IF;
  IF EXISTS(SELECT 1 FROM public.fleet_calendar_days d WHERE d.vehicle_id=p_id AND d.service_date BETWEEN p_start AND p_end AND d.kind='booking')
    THEN RAISE EXCEPTION 'Vehicle already reserved'; END IF;
  IF p_kind='available' THEN
    DELETE FROM public.fleet_calendar_days WHERE vehicle_id=p_id AND service_date BETWEEN p_start AND p_end AND kind<>'booking';
  ELSE
    INSERT INTO public.fleet_calendar_days(vehicle_id,service_date,kind,note)
    SELECT p_id,p_start+n,p_kind,left(coalesce(p_note,''),500) FROM generate_series(0,p_end-p_start) AS n
    ON CONFLICT(vehicle_id,service_date) DO UPDATE SET kind=excluded.kind,note=excluded.note
      WHERE fleet_calendar_days.kind<>'booking';
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.set_fleet_calendar_days(uuid,date,date,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_fleet_calendar_days(uuid,date,date,text,text) TO authenticated;
