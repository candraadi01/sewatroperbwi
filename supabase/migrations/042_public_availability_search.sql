-- Supply the search calendar and its results from the same published schedules.
CREATE OR REPLACE FUNCTION public.fleet_search_calendar(
  p_products uuid[], p_start date, p_end date, p_passengers integer,
  p_include_fixture boolean DEFAULT false, p_group_dates boolean DEFAULT false
)
RETURNS TABLE(product_id uuid, service_date date, needs_confirmation boolean, available_units integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH candidates AS (
    SELECT p.id, p.duration_minutes, p.default_start_time, p.min_booking_hours,
           greatest(1, ceil(p_passengers::numeric / greatest(p.passenger_capacity, 1)))::int AS units,
           p.fleet_vehicle_id IS NULL AND NOT EXISTS (
             SELECT 1 FROM public.fleet_package_vehicles l JOIN public.fleet_vehicles v ON v.id=l.vehicle_id
             WHERE l.product_id=p.id AND (NOT v.is_fixture OR p_include_fixture)
           ) AS manual
    FROM public.products p
    WHERE p.id=ANY(p_products) AND cardinality(p_products)<=200
      AND p.status='active' AND p.is_owner_approved AND NOT p.is_sample_data
      AND p_passengers BETWEEN 1 AND 200
      AND p_passengers <= p.passenger_capacity * CASE WHEN p.fleet_vehicle_id IS NULL THEN 10 ELSE 1 END
  ), open_days AS (
    SELECT p.id, p_start+n AS day, p.manual, capacity.units
    FROM candidates p
    CROSS JOIN generate_series(0, CASE WHEN p_end-p_start BETWEEN 0 AND 30 THEN p_end-p_start ELSE -1 END) n
    CROSS JOIN LATERAL (
      SELECT max(CASE WHEN p.manual THEN
          CASE WHEN NOT EXISTS (
            SELECT 1 FROM public.blackout_dates b
            WHERE b.date BETWEEN p_start+n AND ((p_start+n+t.departure)+make_interval(mins=>greatest(coalesce(p.duration_minutes,1)-1,0)))::date
              AND (b.product_id IS NULL OR b.product_id=p.id)
          ) THEN coalesce((
            SELECT min(greatest(0,q.max_units-q.booked_units)) FROM public.sales_quotas q
            WHERE q.product_id=p.id AND q.date=p_start+n
          ), 10) ELSE 0 END
        ELSE public.fleet_product_open_units(
          p.id, p_start+n, t.departure, ceil(p_passengers::numeric/p.units)::int, p_include_fixture
        ) END) AS units
      FROM unnest(regexp_split_to_array(
        coalesce(nullif(trim(p.default_start_time::text), ''), '08:00'), '\s*,\s*'
      )) AS slots(raw)
      CROSS JOIN LATERAL (
        SELECT substring(trim(slots.raw) FROM '^([01][0-9]:[0-5][0-9]|2[0-3]:[0-5][0-9])')::time AS departure
      ) t
      WHERE ((p_start+n+t.departure) AT TIME ZONE 'Asia/Jakarta') >= now() + make_interval(hours=>coalesce(p.min_booking_hours,0))
    ) capacity
    WHERE capacity.units >= p.units
  )
  SELECT CASE WHEN p_group_dates THEN NULL::uuid ELSE o.id END, o.day, bool_and(o.manual),
         coalesce(max(o.units) FILTER (WHERE NOT o.manual),0)
  FROM open_days o GROUP BY 1, 2
$$;
REVOKE ALL ON FUNCTION public.fleet_search_calendar(uuid[],date,date,integer,boolean,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fleet_search_calendar(uuid[],date,date,integer,boolean,boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.fleet_product_calendar(
  p_product uuid, p_start date, p_end date, p_include_fixture boolean DEFAULT false
)
RETURNS TABLE(service_date date, available_units integer, needs_confirmation boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  WITH offsets AS (
    SELECT generate_series(0, CASE WHEN p_end-p_start BETWEEN 0 AND 90 THEN p_end-p_start ELSE -1 END, 31) AS n
  ), open_days AS (
    SELECT found.* FROM offsets
    CROSS JOIN LATERAL public.fleet_search_calendar(
      ARRAY[p_product], p_start+n, least(p_end,p_start+n+30), 1, p_include_fixture, false
    ) found
  )
  SELECT p_start+n, coalesce(o.available_units,0), coalesce(o.needs_confirmation,false)
  FROM generate_series(0, CASE WHEN p_end-p_start BETWEEN 0 AND 90 THEN p_end-p_start ELSE -1 END) n
  LEFT JOIN open_days o ON o.service_date=p_start+n
  WHERE EXISTS (SELECT 1 FROM public.products p
    WHERE p.id=p_product AND p.status='active' AND p.is_owner_approved AND NOT p.is_sample_data)
$$;

-- The existing destination row policy already requires an active Admin.
GRANT DELETE ON public.destinations TO authenticated;
