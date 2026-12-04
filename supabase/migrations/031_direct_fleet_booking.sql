-- Give each directly bookable vehicle a distinct product for the existing quote and booking UI.


CREATE FUNCTION public.sync_fleet_rental_product() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p_id uuid;
BEGIN
 IF NEW.published IS NOT DISTINCT FROM OLD.published THEN RETURN NEW; END IF;
 IF NEW.published IS NULL THEN
   UPDATE public.products SET status='inactive',updated_at=now() WHERE fleet_vehicle_id=NEW.id;
   RETURN NEW;
 END IF;
 INSERT INTO public.products(fleet_vehicle_id,name,slug,description,short_description,service_type,status,
   passenger_capacity,driver_included,duration_minutes,cover_image_url,included_facilities,is_sample_data,is_owner_approved,sort_order)
 VALUES(NEW.id,NEW.published->>'name','armada-'||NEW.id::text,NEW.published->>'description',left(NEW.published->>'description',180),
   CASE WHEN (NEW.published->>'driver_included')::boolean THEN 'harian_sopir'::public.service_type ELSE 'harian_lepas_kunci'::public.service_type END,
   'active',(NEW.published->>'seats')::integer,(NEW.published->>'driver_included')::boolean,
   (NEW.published->>'rental_hours')::integer*60,NEW.published->>'photo',
   string_to_array(NEW.published->>'facilities',','),false,true,9999)
 ON CONFLICT(fleet_vehicle_id) DO UPDATE SET name=excluded.name,description=excluded.description,short_description=excluded.short_description,
   service_type=excluded.service_type,status='active',passenger_capacity=excluded.passenger_capacity,
   driver_included=excluded.driver_included,duration_minutes=excluded.duration_minutes,cover_image_url=excluded.cover_image_url,
   included_facilities=excluded.included_facilities,updated_at=now() RETURNING id INTO p_id;
 UPDATE public.pricing_rules SET base_price=(NEW.published->>'sale_price')::integer
 WHERE product_id=p_id AND name='Tarif armada';
 IF NOT FOUND THEN
   INSERT INTO public.pricing_rules(product_id,name,base_price,price_unit,is_active,is_sample_data,priority)
   VALUES(p_id,'Tarif armada',(NEW.published->>'sale_price')::integer,'per_vehicle',true,false,10);
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_fleet_rental_product() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER fleet_publish_rental_product AFTER UPDATE OF published ON public.fleet_vehicles
FOR EACH ROW EXECUTE FUNCTION public.sync_fleet_rental_product();
