-- Keep legacy IDs for existing bookings and quotes. New selections are publication-specific.
ALTER TABLE public.pickup_zones ADD COLUMN product_id uuid REFERENCES public.products(id);
CREATE INDEX pickup_zones_product_order_idx ON public.pickup_zones (product_id, sort_order, id);

INSERT INTO public.pickup_zones (product_id, name, description, additional_cost, is_active, sort_order)
SELECT p.id, z.name, z.description, z.additional_cost, true, z.sort_order
FROM public.products p
CROSS JOIN public.pickup_zones z
WHERE p.status = 'active' AND NOT p.is_sample_data
  AND z.product_id IS NULL AND z.is_active;

CREATE FUNCTION public.validate_quote_pickup_area() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE area public.pickup_zones;
BEGIN
  IF NEW.pickup_zone_id IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO area FROM public.pickup_zones WHERE id = NEW.pickup_zone_id FOR SHARE;
  IF NOT FOUND OR NOT area.is_active OR (
    area.product_id IS NOT NULL AND (
      area.product_id <> NEW.product_id OR NEW.pickup_cost <> area.additional_cost::bigint * NEW.num_units
    )
  ) THEN
    RAISE EXCEPTION 'Pickup area unavailable or price changed' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.validate_quote_pickup_area() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER validate_quote_pickup_area
  BEFORE INSERT OR UPDATE OF pickup_zone_id, product_id, num_units, pickup_cost ON public.quotes
  FOR EACH ROW EXECUTE FUNCTION public.validate_quote_pickup_area();
