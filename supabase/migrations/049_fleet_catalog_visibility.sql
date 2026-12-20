-- Catalog visibility follows the approved fleet snapshot and active owner.
CREATE FUNCTION public.fleet_catalog_visible(p_vehicle uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.fleet_vehicles v JOIN public.profiles o ON o.id=v.owner_id
    WHERE v.id=p_vehicle AND v.published IS NOT NULL AND NOT v.is_fixture AND o.account_status='active'
      AND EXISTS(SELECT 1 FROM public.user_roles r WHERE r.user_id=o.id AND r.role='owner')
  )
$$;
REVOKE ALL ON FUNCTION public.fleet_catalog_visible(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fleet_catalog_visible(uuid) TO anon,authenticated;

DROP POLICY products_public_read ON public.products;
CREATE POLICY products_public_read ON public.products FOR SELECT TO anon,authenticated
USING (status='active' AND is_owner_approved AND NOT is_sample_data
  AND (fleet_vehicle_id IS NULL OR public.fleet_catalog_visible(fleet_vehicle_id)));

-- The owner can still manage their own publication, including test and inactive rows.
CREATE POLICY products_owner_read ON public.products FOR SELECT TO authenticated
USING (fleet_vehicle_id IS NOT NULL AND EXISTS (
  SELECT 1 FROM public.fleet_vehicles v WHERE v.id=fleet_vehicle_id AND v.owner_id=auth.uid()
));

-- Only the authenticated backend may opt into fixture visibility.
REVOKE ALL ON FUNCTION public.public_fleet_catalog(date,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.public_fleet_catalog(date,integer,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.fleet_product_open_units(uuid,date,time,integer,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_product_open_units(uuid,date,time,integer,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.fleet_product_calendar(uuid,date,date,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_product_calendar(uuid,date,date,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.sync_fleet_rental_product() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p_id uuid; v jsonb := NEW.published;
BEGIN
 IF NEW.published IS NOT DISTINCT FROM OLD.published AND (
   NEW.published IS NULL OR EXISTS(
     SELECT 1 FROM public.products p JOIN public.pricing_rules r ON r.product_id=p.id
     WHERE p.fleet_vehicle_id=NEW.id AND p.status='active' AND p.is_owner_approved AND NOT p.is_sample_data
       AND r.name='Tarif armada' AND r.is_active AND NOT r.is_sample_data AND r.base_price=(v->>'sale_price')::integer
   )
 ) THEN RETURN NEW; END IF;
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
   service_type=excluded.service_type,status='active',is_owner_approved=true,is_sample_data=false,passenger_capacity=excluded.passenger_capacity,
   driver_included=excluded.driver_included,duration_minutes=excluded.duration_minutes,cover_image_url=excluded.cover_image_url,
   included_facilities=excluded.included_facilities,
   excluded_facilities=CASE WHEN v ? 'excluded_facilities' THEN excluded.excluded_facilities ELSE products.excluded_facilities END,
   route_name=CASE WHEN v ? 'route_name' THEN excluded.route_name ELSE products.route_name END,
   default_start_time=CASE WHEN v ? 'departure_times' THEN excluded.default_start_time ELSE products.default_start_time END,
   min_booking_hours=CASE WHEN v ? 'min_booking_hours' THEN excluded.min_booking_hours ELSE products.min_booking_hours END,
   gallery_images=CASE WHEN v ? 'gallery' THEN excluded.gallery_images ELSE products.gallery_images END,
   updated_at=now() RETURNING id INTO p_id;
 UPDATE public.pricing_rules SET base_price=(v->>'sale_price')::integer,is_active=true,is_sample_data=false WHERE product_id=p_id AND name='Tarif armada';
 IF NOT FOUND THEN
   INSERT INTO public.pricing_rules(product_id,name,base_price,price_unit,is_active,is_sample_data,priority)
   VALUES(p_id,'Tarif armada',(v->>'sale_price')::integer,'per_vehicle',true,false,10);
 END IF;
 RETURN NEW;
END $$;

-- Reconcile only publications whose catalogue or approved fare is absent or stale.
UPDATE public.fleet_vehicles v SET published=v.published
WHERE v.published IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.products p JOIN public.pricing_rules r ON r.product_id=p.id
  WHERE p.fleet_vehicle_id=v.id AND p.status='active' AND p.is_owner_approved AND NOT p.is_sample_data
    AND r.name='Tarif armada' AND r.is_active AND NOT r.is_sample_data
    AND r.base_price=(v.published->>'sale_price')::integer
);
