-- Copy settings independently for new or empty publications.
CREATE FUNCTION public.seed_publication_pickups(p_product uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.products WHERE id = p_product AND status = 'active' AND NOT is_sample_data FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.pickup_zones WHERE product_id = p_product) THEN RETURN; END IF;

  INSERT INTO public.pickup_zones (product_id, name, description, additional_cost, sort_order)
  SELECT p_product, name, description, additional_cost, sort_order
  FROM public.pickup_zones WHERE product_id IS NULL AND is_active;

  -- Use the original project tariffs if legacy templates are incomplete.
  INSERT INTO public.pickup_zones (product_id, name, description, additional_cost, sort_order)
  SELECT p_product, 'Kota Banyuwangi', 'Area dalam kota Banyuwangi', 0, 1
  WHERE NOT EXISTS (SELECT 1 FROM public.pickup_zones WHERE product_id = p_product AND additional_cost = 0);
  INSERT INTO public.pickup_zones (product_id, name, description, additional_cost, sort_order)
  SELECT p_product, 'Pelabuhan Ketapang', 'Penjemputan di pelabuhan feri', 50000, 3
  WHERE NOT EXISTS (SELECT 1 FROM public.pickup_zones WHERE product_id = p_product AND additional_cost > 0);
END;
$$;
REVOKE ALL ON FUNCTION public.seed_publication_pickups(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.seed_pickups_on_publication() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.seed_publication_pickups(NEW.id);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.seed_pickups_on_publication() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER seed_pickups_on_publication
  AFTER INSERT OR UPDATE OF status ON public.products
  FOR EACH ROW WHEN (NEW.status = 'active' AND NOT NEW.is_sample_data)
  EXECUTE FUNCTION public.seed_pickups_on_publication();

SELECT public.seed_publication_pickups(id)
FROM public.products
WHERE status = 'active' AND NOT is_sample_data;
