-- Extend the existing review flow, keeping draft fields private until approval.
ALTER TABLE public.products ADD COLUMN IF NOT EXISTS gallery_images text[] DEFAULT '{}';

CREATE OR REPLACE FUNCTION public.fleet_draft(p jsonb, p_base integer) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path='' AS $$
DECLARE
  seats integer := (p->>'seats')::integer;
  photo text := trim(p->>'photo');
  rental_hours integer := (p->>'rental_hours')::integer;
  driver_included boolean := (p->>'driver_included')::boolean;
  service_kind text := p->>'service_kind';
  departure_times text := p->>'departure_times';
  lead_hours integer := (p->>'min_booking_hours')::integer;
  gallery text := p->>'gallery';
BEGIN
  IF rental_hours IS NULL OR rental_hours NOT BETWEEN 1 AND 72 OR driver_included IS NULL
    OR p_base IS NULL OR p_base<1 OR seats IS NULL OR seats NOT BETWEEN 1 AND 20
    OR length(coalesce(trim(p->>'name'),'')) NOT BETWEEN 2 AND 100
    OR length(coalesce(trim(p->>'model'),'')) NOT BETWEEN 2 AND 100
    OR length(coalesce(trim(p->>'description'),'')) NOT BETWEEN 10 AND 2000
    OR length(coalesce(p->>'facilities',''))>800 OR length(coalesce(photo,'')) NOT BETWEEN 1 AND 500
    OR NOT (photo ~ '^/images/[[:alnum:]/_.-]+$' OR photo ~ '^https://[[:alnum:].-]+/[^[:space:]]+$')
    OR service_kind NOT IN ('harian','paket_rute')
    OR (service_kind='paket_rute' AND length(trim(coalesce(p->>'route_name','')))=0)
    OR length(coalesce(p->>'route_name',''))>500 OR length(coalesce(p->>'short_description',''))>180
    OR length(coalesce(p->>'excluded_facilities',''))>800
    OR lead_hours NOT BETWEEN 0 AND 72
    OR length(coalesce(departure_times,''))>800
    OR departure_times !~ '^([01][0-9]|2[0-3]):[0-5][0-9](,[[:space:]]*([01][0-9]|2[0-3]):[0-5][0-9])*$'
    OR length(coalesce(gallery,''))>4000
    OR EXISTS(SELECT 1 FROM regexp_split_to_table(coalesce(gallery,''), E'\\r?\\n') x
      WHERE trim(x)<>'' AND NOT (trim(x) ~ '^/images/[[:alnum:]/_.-]+$' OR trim(x) ~ '^https://[[:alnum:].-]+/[^[:space:]]+$'))
  THEN RAISE EXCEPTION 'Invalid vehicle details'; END IF;
  RETURN jsonb_build_object('name',trim(p->>'name'),'model',trim(p->>'model'),'seats',seats,
    'photo',photo,'description',trim(p->>'description'),'facilities',trim(coalesce(p->>'facilities','')),
    'owner_base_price',p_base,'rental_hours',rental_hours,'driver_included',driver_included)
    || jsonb_strip_nulls(jsonb_build_object('service_kind',service_kind,'route_name',p->>'route_name',
      'short_description',p->>'short_description','excluded_facilities',p->>'excluded_facilities',
      'departure_times',departure_times,'min_booking_hours',lead_hours,'gallery',gallery));
END $$;

CREATE OR REPLACE FUNCTION public.sync_fleet_rental_product() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p_id uuid; v jsonb := NEW.published;
BEGIN
 IF NEW.published IS NOT DISTINCT FROM OLD.published THEN RETURN NEW; END IF;
 IF NEW.published IS NULL THEN
   UPDATE public.products SET status='inactive',updated_at=now() WHERE fleet_vehicle_id=NEW.id;
   RETURN NEW;
 END IF;
 INSERT INTO public.products(fleet_vehicle_id,name,slug,description,short_description,service_type,status,
   passenger_capacity,driver_included,duration_minutes,cover_image_url,included_facilities,excluded_facilities,
   route_name,default_start_time,min_booking_hours,gallery_images,is_sample_data,is_owner_approved,sort_order)
 VALUES(NEW.id,v->>'name','armada-'||NEW.id::text,v->>'description',coalesce(nullif(v->>'short_description',''),left(v->>'description',180)),
   CASE WHEN v->>'service_kind'='paket_rute' THEN 'paket_rute'::public.service_type
        WHEN (v->>'driver_included')::boolean THEN 'harian_sopir'::public.service_type ELSE 'harian_lepas_kunci'::public.service_type END,
   'active',(v->>'seats')::integer,(v->>'driver_included')::boolean,
   (v->>'rental_hours')::integer*60,v->>'photo',
   ARRAY(SELECT trim(x) FROM regexp_split_to_table(v->>'facilities', E'[,\\r\\n]+') x WHERE trim(x)<>''),
   ARRAY(SELECT trim(x) FROM regexp_split_to_table(v->>'excluded_facilities', E'[,\\r\\n]+') x WHERE trim(x)<>''),
   coalesce(v->>'route_name',''),coalesce(v->>'departure_times','08:00'),coalesce((v->>'min_booking_hours')::integer,24),
   ARRAY(SELECT trim(x) FROM regexp_split_to_table(v->>'gallery', E'\\r?\\n') x WHERE trim(x)<>''),
   false,true,9999)
 ON CONFLICT(fleet_vehicle_id) DO UPDATE SET name=excluded.name,description=excluded.description,short_description=excluded.short_description,
   service_type=excluded.service_type,status='active',passenger_capacity=excluded.passenger_capacity,
   driver_included=excluded.driver_included,duration_minutes=excluded.duration_minutes,cover_image_url=excluded.cover_image_url,
   included_facilities=excluded.included_facilities,
   excluded_facilities=CASE WHEN v ? 'excluded_facilities' THEN excluded.excluded_facilities ELSE products.excluded_facilities END,
   route_name=CASE WHEN v ? 'route_name' THEN excluded.route_name ELSE products.route_name END,
   default_start_time=CASE WHEN v ? 'departure_times' THEN excluded.default_start_time ELSE products.default_start_time END,
   min_booking_hours=CASE WHEN v ? 'min_booking_hours' THEN excluded.min_booking_hours ELSE products.min_booking_hours END,
   gallery_images=CASE WHEN v ? 'gallery' THEN excluded.gallery_images ELSE products.gallery_images END,
   updated_at=now() RETURNING id INTO p_id;
 UPDATE public.pricing_rules SET base_price=(v->>'sale_price')::integer WHERE product_id=p_id AND name='Tarif armada';
 IF NOT FOUND THEN
   INSERT INTO public.pricing_rules(product_id,name,base_price,price_unit,is_active,is_sample_data,priority)
   VALUES(p_id,'Tarif armada',(v->>'sale_price')::integer,'per_vehicle',true,false,10);
 END IF;
 RETURN NEW;
END $$;

-- Preserve existing catalog settings when owners open older drafts.
UPDATE public.fleet_vehicles f SET draft=jsonb_build_object(
  'service_kind',CASE WHEN p.service_type='paket_rute' THEN 'paket_rute' ELSE 'harian' END,
  'route_name',coalesce(p.route_name,''),'short_description',coalesce(p.short_description,''),
  'excluded_facilities',array_to_string(p.excluded_facilities,E'\n'),
  'departure_times',p.default_start_time,'min_booking_hours',p.min_booking_hours,
  'gallery',array_to_string(p.gallery_images,E'\n')) || f.draft
FROM public.products p WHERE p.fleet_vehicle_id=f.id;
