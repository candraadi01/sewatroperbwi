-- Normalize legacy positions before enforcing uniqueness for published packages.
WITH ranked AS (
  SELECT id, row_number() OVER (ORDER BY sort_order, name, id)::integer AS position
  FROM public.products WHERE status = 'active' AND fleet_vehicle_id IS NULL
)
UPDATE public.products p SET sort_order = ranked.position
FROM ranked WHERE p.id = ranked.id AND p.sort_order IS DISTINCT FROM ranked.position;

ALTER TABLE public.products ADD COLUMN catalog_position integer GENERATED ALWAYS AS (
  CASE WHEN status = 'active' AND fleet_vehicle_id IS NULL THEN sort_order END
) STORED;
ALTER TABLE public.products ADD CONSTRAINT products_catalog_position_unique
  UNIQUE (catalog_position) DEFERRABLE INITIALLY DEFERRED;

CREATE OR REPLACE FUNCTION public.move_admin_catalog_product(p_id uuid, p_position integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  package_count integer;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') OR NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Admin required';
  END IF;
  PERFORM pg_advisory_xact_lock(41040);
  SELECT count(*) INTO package_count FROM products WHERE catalog_position IS NOT NULL;
  IF p_position IS NULL OR p_position NOT BETWEEN 1 AND package_count OR NOT EXISTS (
    SELECT 1 FROM products WHERE id = p_id AND catalog_position IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Invalid catalog position';
  END IF;

  WITH remaining AS (
    SELECT id, row_number() OVER (ORDER BY catalog_position)::integer AS position
    FROM products WHERE catalog_position IS NOT NULL AND id <> p_id
  ), reordered AS (
    SELECT id, position + CASE WHEN position >= p_position THEN 1 ELSE 0 END AS position FROM remaining
    UNION ALL SELECT p_id, p_position
  )
  UPDATE products p SET sort_order = reordered.position
  FROM reordered WHERE p.id = reordered.id AND p.sort_order IS DISTINCT FROM reordered.position;
END;
$$;
REVOKE ALL ON FUNCTION public.move_admin_catalog_product(uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.move_admin_catalog_product(uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_admin_catalog_product(
  p jsonb, p_id uuid, p_best_seller boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  saved_id uuid;
  existing products%ROWTYPE;
  position integer;
  departure text;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') OR NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Admin required';
  END IF;
  IF p_best_seller IS NULL THEN
    RAISE EXCEPTION 'Best Seller selection required';
  END IF;
  PERFORM pg_advisory_xact_lock(41040);
  IF p_id IS NOT NULL THEN
    SELECT * INTO STRICT existing FROM products WHERE id = p_id AND fleet_vehicle_id IS NULL FOR UPDATE;
  END IF;
  position := coalesce(existing.sort_order, 0);
  IF p->>'status' = 'active' AND existing.catalog_position IS NULL THEN
    SELECT coalesce(max(catalog_position), 0) + 1 INTO position FROM products;
  END IF;
  departure := coalesce(existing.default_start_time, nullif(p->>'default_start_time', ''), '08:00');
  saved_id := public.save_admin_product(p || jsonb_build_object(
    'sort_order', position, 'default_start_time', departure
  ), p_id);
  UPDATE products SET is_best_seller = p_best_seller
  WHERE id = saved_id AND is_best_seller IS DISTINCT FROM p_best_seller;
  RETURN saved_id;
END;
$$;
