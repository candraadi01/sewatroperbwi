CREATE FUNCTION public.owner_save_pickup_area(p_product uuid,p_id uuid,p_operation text,p_name text,p_description text,p_cost integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NOT public.fleet_actor_is('owner') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.products p JOIN public.fleet_vehicles v ON v.id=p.fleet_vehicle_id
    WHERE p.id=p_product AND v.owner_id=auth.uid() AND v.published IS NOT NULL AND p.status='active' AND NOT p.is_sample_data
    FOR UPDATE OF v;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle unavailable' USING ERRCODE='42501'; END IF;
  IF p_operation='remove' THEN
    UPDATE public.pickup_zones SET is_active=false WHERE id=p_id AND product_id=p_product AND is_active;
    IF NOT FOUND THEN RAISE EXCEPTION 'Pickup area unavailable'; END IF;
  ELSIF p_operation='save' THEN
    IF length(trim(coalesce(p_name,''))) NOT BETWEEN 1 AND 100 OR length(coalesce(p_description,''))>400
      OR p_cost IS NULL OR p_cost NOT BETWEEN 0 AND 100000000 THEN RAISE EXCEPTION 'Invalid pickup area'; END IF;
    IF p_id IS NULL THEN
      INSERT INTO public.pickup_zones(product_id,name,description,additional_cost) VALUES(p_product,trim(p_name),trim(p_description),p_cost);
    ELSE
      UPDATE public.pickup_zones SET name=trim(p_name),description=trim(p_description),additional_cost=p_cost WHERE id=p_id AND product_id=p_product AND is_active;
      IF NOT FOUND THEN RAISE EXCEPTION 'Pickup area unavailable'; END IF;
    END IF;
  ELSE RAISE EXCEPTION 'Invalid operation'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.owner_save_pickup_area(uuid,uuid,text,text,text,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.owner_save_pickup_area(uuid,uuid,text,text,text,integer) TO authenticated;
