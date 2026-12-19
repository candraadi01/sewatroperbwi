-- Save publication details, color choices and optional availability together.
CREATE FUNCTION public.save_fleet_submission(
  p_id uuid, p_details jsonb, p_action text, p_sale integer, p_reason text,
  p_colors text[], p_start date, p_end date, p_kind text, p_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_id uuid; setting_key text; current_value jsonb; custom_colors jsonb;
BEGIN
  IF p_action IN ('draft','submit') THEN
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
    IF p_action IN ('draft','submit') THEN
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

CREATE FUNCTION public.set_fleet_selected_days(p_id uuid,p_dates date[],p_kind text,p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE d date;
BEGIN
  IF cardinality(p_dates) NOT BETWEEN 1 AND 31 THEN RAISE EXCEPTION 'Invalid calendar range'; END IF;
  FOR d IN SELECT DISTINCT unnest(p_dates) ORDER BY 1 LOOP
    PERFORM public.set_fleet_calendar_days(p_id,d,d,p_kind,p_note);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.set_fleet_selected_days(uuid,date[],text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.set_fleet_selected_days(uuid,date[],text,text) TO authenticated;