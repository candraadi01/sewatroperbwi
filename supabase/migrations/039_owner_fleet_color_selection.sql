CREATE FUNCTION public.owner_set_fleet_colors(p_vehicle uuid, p_colors text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  setting_key text := 'fleet_colors:armada:' || p_vehicle::text;
  current_value jsonb;
  custom_colors jsonb;
BEGIN
  IF NOT public.fleet_actor_is('owner') THEN
    RAISE EXCEPTION 'Owner required' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.fleet_vehicles WHERE id = p_vehicle AND owner_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Vehicle unavailable' USING ERRCODE = '42501'; END IF;
  SELECT value INTO current_value FROM public.site_settings WHERE key = setting_key FOR UPDATE;
  custom_colors := CASE WHEN jsonb_typeof(current_value->'custom') = 'array' THEN current_value->'custom' ELSE '[]'::jsonb END;
  IF p_colors IS NULL OR cardinality(p_colors) > 16 OR EXISTS (
    SELECT 1 FROM unnest(p_colors) AS choice(name)
    WHERE name IS NULL OR (name NOT IN ('putih','kuning','oranye','hijau') AND NOT EXISTS (
      SELECT 1 FROM jsonb_array_elements(custom_colors) AS option WHERE option->>'name' = choice.name
    ))
  ) THEN RAISE EXCEPTION 'Invalid color selection'; END IF;

  INSERT INTO public.site_settings AS settings (key, value, category, updated_by, updated_at)
  VALUES (setting_key, jsonb_build_object('available', p_colors, 'custom', custom_colors), 'general', auth.uid(), now())
  ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object(
    'available', p_colors,
    'custom', CASE WHEN jsonb_typeof(settings.value->'custom') = 'array' THEN settings.value->'custom' ELSE '[]'::jsonb END
  ), updated_by = auth.uid(), updated_at = now();
END;
$$;
REVOKE ALL ON FUNCTION public.owner_set_fleet_colors(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.owner_set_fleet_colors(uuid, text[]) TO authenticated;
