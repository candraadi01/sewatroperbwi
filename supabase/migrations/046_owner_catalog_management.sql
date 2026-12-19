-- Owner edits retain both agreed prices and any pending price request.
CREATE FUNCTION public.owner_edit_published_fleet(p_id uuid,p_details jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.fleet_vehicles; details jsonb; base integer; proposed integer;
BEGIN
  IF NOT public.fleet_actor_is('owner') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v FROM public.fleet_vehicles WHERE id=p_id AND owner_id=auth.uid() AND published IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle unavailable' USING ERRCODE='42501'; END IF;
  base := (v.published->>'owner_base_price')::integer;
  IF (p_details->>'owner_base_price')::integer IS DISTINCT FROM base THEN RAISE EXCEPTION 'Agreed price is locked'; END IF;
  details := public.fleet_draft(v.published || p_details,base);
  proposed := CASE WHEN v.publication_status='pending' THEN (v.draft->>'owner_base_price')::integer ELSE base END;
  UPDATE public.fleet_vehicles SET
    published=details||jsonb_build_object('sale_price',v.published->'sale_price'),
    draft=details||jsonb_build_object('owner_base_price',proposed),
    publication_status=CASE WHEN v.publication_status='pending' AND proposed<>base THEN 'pending' ELSE 'published' END,
    rejection_reason=NULL,updated_at=now()
  WHERE id=p_id;
  RETURN p_id;
END $$;
REVOKE ALL ON FUNCTION public.owner_edit_published_fleet(uuid,jsonb) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.owner_request_fleet_price(p_id uuid,p_price integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v public.fleet_vehicles;
BEGIN
  IF NOT public.fleet_actor_is('owner') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
  SELECT * INTO v FROM public.fleet_vehicles WHERE id=p_id AND owner_id=auth.uid() AND published IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle unavailable' USING ERRCODE='42501'; END IF;
  IF p_price IS NULL OR p_price NOT BETWEEN 1 AND 100000000 OR p_price=(v.published->>'owner_base_price')::integer THEN RAISE EXCEPTION 'Invalid requested price'; END IF;
  UPDATE public.fleet_vehicles SET draft=(v.published-'sale_price')||jsonb_build_object('owner_base_price',p_price),
    publication_status='pending',rejection_reason=NULL,updated_at=now() WHERE id=p_id;
END $$;
REVOKE ALL ON FUNCTION public.owner_request_fleet_price(uuid,integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.owner_request_fleet_price(uuid,integer) TO authenticated;

CREATE FUNCTION public.owner_add_fleet_color(p_vehicle uuid,p_colors text[],p_name text,p_swatch text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE setting_key text := 'fleet_colors:armada:'||p_vehicle::text; current_value jsonb; custom_colors jsonb;
BEGIN
  IF NOT public.fleet_actor_is('owner') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
  PERFORM 1 FROM public.fleet_vehicles WHERE id=p_vehicle AND owner_id=auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle unavailable' USING ERRCODE='42501'; END IF;
  SELECT value INTO current_value FROM public.site_settings WHERE key=setting_key FOR UPDATE;
  custom_colors := CASE WHEN jsonb_typeof(current_value->'custom')='array' THEN current_value->'custom' ELSE '[]'::jsonb END;
  IF p_name IS NULL OR p_name !~ '^[[:alnum:]][[:alnum:] -]{0,29}$' OR p_swatch IS NULL OR p_swatch !~ '^#[0-9a-fA-F]{6}$'
    OR lower(p_name) IN ('putih','kuning','oranye','hijau') OR jsonb_array_length(custom_colors)>=12
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(custom_colors) c WHERE lower(c->>'name')=lower(p_name))
  THEN RAISE EXCEPTION 'Invalid custom color'; END IF;
  INSERT INTO public.site_settings(key,value,category,updated_by,updated_at)
  VALUES(setting_key,jsonb_build_object('available','[]'::jsonb,'custom',custom_colors||jsonb_build_array(jsonb_build_object('name',p_name,'swatch',p_swatch))),'general',auth.uid(),now())
  ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=now();
  PERFORM public.owner_set_fleet_colors(p_vehicle,array_append(p_colors,p_name));
END $$;
REVOKE ALL ON FUNCTION public.owner_add_fleet_color(uuid,text[],text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.owner_add_fleet_color(uuid,text[],text,text) TO authenticated;

-- Save publication details, color choices and optional availability together.
CREATE OR REPLACE FUNCTION public.save_fleet_submission(
  p_id uuid, p_details jsonb, p_action text, p_sale integer, p_reason text,
  p_colors text[], p_start date, p_end date, p_kind text, p_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; setting_key text; current_value jsonb; custom_colors jsonb;
BEGIN
  IF p_action='owner_edit' THEN
    v_id := public.owner_edit_published_fleet(p_id,p_details);
  ELSIF p_action IN ('draft','submit') THEN
    v_id := public.owner_save_fleet_vehicle(p_id,p_details,p_action='submit');
  ELSE
    PERFORM public.admin_review_fleet_vehicle(p_id,p_details,p_action,p_sale,p_reason);
    v_id := p_id;
  END IF;
  IF p_action IN ('reject','deactivate') THEN RETURN v_id; END IF;
  IF (SELECT count(*) FROM regexp_split_to_table(coalesce(p_details->>'gallery',''), E'\\r?\\n') x WHERE trim(x)<>'')>4 THEN
    RAISE EXCEPTION 'Maximum five photos';
  END IF;
  IF p_colors IS NOT NULL THEN
    IF p_action IN ('draft','submit','owner_edit') THEN
      PERFORM public.owner_set_fleet_colors(v_id,p_colors);
    ELSE
      setting_key := 'fleet_colors:armada:' || v_id::text;
      SELECT value INTO current_value FROM public.site_settings WHERE key=setting_key FOR UPDATE;
      custom_colors := CASE WHEN jsonb_typeof(current_value->'custom')='array' THEN current_value->'custom' ELSE '[]'::jsonb END;
      IF cardinality(p_colors)>16 OR EXISTS (
        SELECT 1 FROM unnest(p_colors) choice(name) WHERE name IS NULL OR
        (name NOT IN ('putih','kuning','oranye','hijau') AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(custom_colors) option WHERE option->>'name'=choice.name))
      ) THEN RAISE EXCEPTION 'Invalid color selection'; END IF;
      INSERT INTO public.site_settings(key,value,category,updated_by,updated_at)
      VALUES(setting_key,jsonb_build_object('available',p_colors,'custom',custom_colors),'general',auth.uid(),now())
      ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_by=excluded.updated_by,updated_at=now();
    END IF;
  END IF;
  IF p_start IS NOT NULL OR p_end IS NOT NULL THEN
    PERFORM public.set_fleet_calendar_days(v_id,p_start,coalesce(p_end,p_start),p_kind,p_note);
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.save_fleet_submission(uuid,jsonb,text,integer,text,text[],date,date,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_fleet_submission(uuid,jsonb,text,integer,text,text[],date,date,text,text) TO authenticated;
