-- Save the existing product fields and the ribbon in one transaction.
CREATE OR REPLACE FUNCTION public.save_admin_catalog_product(
  p jsonb, p_id uuid, p_best_seller boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  saved_id uuid;
BEGIN
  IF NOT has_role(auth.uid(), 'admin') OR NOT EXISTS (
    SELECT 1 FROM profiles WHERE id = auth.uid() AND account_status = 'active'
  ) THEN
    RAISE EXCEPTION 'Admin required';
  END IF;
  IF p_best_seller IS NULL THEN
    RAISE EXCEPTION 'Best Seller selection required';
  END IF;

  saved_id := public.save_admin_product(p, p_id);
  UPDATE public.products
  SET is_best_seller = p_best_seller
  WHERE id = saved_id AND fleet_vehicle_id IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catalog package required';
  END IF;
  RETURN saved_id;
END;
$$;

REVOKE ALL ON FUNCTION public.save_admin_catalog_product(jsonb, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_admin_catalog_product(jsonb, uuid, boolean) TO authenticated;
