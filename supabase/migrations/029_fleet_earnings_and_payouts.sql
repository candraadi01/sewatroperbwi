-- Existing requests stay unclassified and are excluded from automated balances.
ALTER TABLE public.payout_requests
  ADD COLUMN payment_environment text CHECK (payment_environment IN ('sandbox','production')),
  ADD COLUMN request_key uuid;
CREATE UNIQUE INDEX payout_verified_request_key ON public.payout_requests(owner_id,request_key) WHERE request_key IS NOT NULL;

CREATE FUNCTION public.owner_fleet_balance(p_owner uuid,p_mode text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 WITH earned AS (
   SELECT a.owner_base_price, b.status, b.outstanding, paid.amount AS verified_amount, b.total_amount
   FROM public.fleet_booking_units a JOIN public.bookings b ON b.id=a.booking_id
   JOIN public.fleet_vehicles v ON v.id=a.vehicle_id
   CROSS JOIN LATERAL (
     SELECT coalesce(sum(l.amount),0) AS amount, bool_and(
       l.description='Midtrans verified' AND pa.status IN ('captured','settlement') AND CASE p_mode
         WHEN 'sandbox' THEN coalesce(pa.snap_redirect_url ~ '^https://app[.]sandbox[.]midtrans[.]com/',false)
         WHEN 'production' THEN coalesce(pa.snap_redirect_url ~ '^https://app[.]midtrans[.]com/',false)
         ELSE false END
     ) AS verified_mode
     FROM public.payment_ledger l LEFT JOIN public.payment_attempts pa ON pa.id=l.payment_attempt_id
     WHERE l.booking_id=b.id AND l.entry_type='payment'
   ) paid
   WHERE a.owner_id=p_owner AND paid.verified_mode IS TRUE AND (p_mode='sandbox' OR NOT v.is_fixture)
   AND b.status IN ('payment_received','confirmed','in_progress','completed')
   AND NOT EXISTS(SELECT 1 FROM public.payment_ledger r WHERE r.booking_id=b.id AND r.entry_type='refund')
 ), totals AS (
   SELECT coalesce(sum(owner_base_price) FILTER (WHERE status='completed' AND outstanding=0 AND verified_amount=total_amount),0) AS eligible,
   coalesce(sum(owner_base_price) FILTER (WHERE status<>'completed' OR outstanding<>0 OR verified_amount<>total_amount),0) AS pending
   FROM earned
 ), requests AS (
   SELECT coalesce(sum(amount) FILTER (WHERE payment_environment=p_mode AND status IN ('pending','approved')),0) AS reserved,
   coalesce(sum(amount) FILTER (WHERE payment_environment=p_mode AND status='transferred'),0) AS transferred,
   count(*) FILTER(WHERE payment_environment IS NULL) AS unreconciled
   FROM public.payout_requests WHERE owner_id=p_owner AND (payment_environment=p_mode OR payment_environment IS NULL)
 )
 SELECT jsonb_build_object('pending',pending,'available',CASE WHEN p_mode='production' AND unreconciled>0 THEN 0 ELSE greatest(eligible-reserved-transferred,0) END,
   'reserved',reserved,'transferred',transferred,'unreconciled',unreconciled) FROM totals,requests
$$;
REVOKE ALL ON FUNCTION public.owner_fleet_balance(uuid,text) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.get_my_fleet_balance(p_mode text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.fleet_actor_is('owner') THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 IF p_mode IS NULL OR p_mode NOT IN ('sandbox','production') THEN RAISE EXCEPTION 'Invalid mode'; END IF;
 RETURN public.owner_fleet_balance(auth.uid(),p_mode);
END $$;
REVOKE ALL ON FUNCTION public.get_my_fleet_balance(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_fleet_balance(text) TO authenticated;

CREATE FUNCTION public.request_owner_fleet_payout(p_owner uuid,p_mode text,p_key uuid,p_amount integer,p_bank text,p_account text,p_holder text)
RETURNS public.payout_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.payout_requests;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles ur ON ur.user_id=p.id
   WHERE p.id=p_owner AND p.account_status='active' AND ur.role='owner')
  THEN RAISE EXCEPTION 'Owner required' USING ERRCODE='42501'; END IF;
 IF p_mode IS NULL OR p_mode NOT IN ('sandbox','production') OR p_key IS NULL OR p_amount IS NULL OR p_amount<100000
  OR length(trim(coalesce(p_bank,''))) NOT BETWEEN 2 AND 50
  OR length(trim(coalesce(p_account,''))) NOT BETWEEN 4 AND 35
  OR length(trim(coalesce(p_holder,''))) NOT BETWEEN 2 AND 100 THEN RAISE EXCEPTION 'Invalid request'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fleet-payout:'||p_owner::text||':'||p_mode,0));
 SELECT * INTO r FROM public.payout_requests WHERE owner_id=p_owner AND request_key=p_key;
 IF FOUND THEN
   IF (r.payment_environment,r.amount,r.bank_name,r.account_number,r.account_holder) IS DISTINCT FROM
      (p_mode,p_amount,trim(p_bank),trim(p_account),trim(p_holder)) THEN RAISE EXCEPTION 'Idempotency key conflict'; END IF;
   RETURN r;
 END IF;
 IF (public.owner_fleet_balance(p_owner,p_mode)->>'available')::bigint<p_amount THEN RAISE EXCEPTION 'Insufficient balance'; END IF;
 INSERT INTO public.payout_requests(owner_id,amount,bank_name,account_number,account_holder,payment_environment,request_key)
 VALUES(p_owner,p_amount,trim(p_bank),trim(p_account),trim(p_holder),p_mode,p_key) RETURNING * INTO r;
 RETURN r;
END $$;
REVOKE ALL ON FUNCTION public.request_owner_fleet_payout(uuid,text,uuid,integer,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.request_owner_fleet_payout(uuid,text,uuid,integer,text,text,text) TO service_role;

CREATE FUNCTION public.admin_transition_fleet_payout(p_admin uuid,p_id uuid,p_mode text,p_action text,p_reason text,p_proof text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.payout_requests; result text;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.user_roles ur ON ur.user_id=p.id
   WHERE p.id=p_admin AND p.account_status='active' AND ur.role='admin')
  THEN RAISE EXCEPTION 'Admin required' USING ERRCODE='42501'; END IF;
 SELECT * INTO STRICT r FROM public.payout_requests WHERE id=p_id;
 IF r.payment_environment IS NULL OR r.payment_environment IS DISTINCT FROM p_mode OR r.owner_id=p_admin
   THEN RAISE EXCEPTION 'Payout requires reconciliation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('fleet-payout:'||r.owner_id::text||':'||p_mode,0));
 SELECT * INTO STRICT r FROM public.payout_requests WHERE id=p_id FOR UPDATE;
 IF p_action='approve' AND r.status='pending' THEN result:='approved';
 ELSIF p_action='reject' AND r.status IN ('pending','approved') AND length(trim(coalesce(p_reason,'')))>0 THEN result:='rejected';
 ELSIF p_action='transfer' AND r.status='approved' AND (p_mode='sandbox' OR p_proof ~ '^https://')
  THEN result:='transferred';
 ELSE RAISE EXCEPTION 'Invalid payout transition'; END IF;
 UPDATE public.payout_requests SET status=result,processed_at=now(),admin_notes=left(coalesce(p_reason,''),1000),
   transfer_proof_url=CASE WHEN result='transferred' AND p_mode='production' THEN left(p_proof,2000) ELSE '' END
 WHERE id=p_id;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.admin_transition_fleet_payout(uuid,uuid,text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_transition_fleet_payout(uuid,uuid,text,text,text,text) TO service_role;

CREATE FUNCTION public.get_my_fleet_trips()
RETURNS TABLE(booking_code text,service_date date,status text,vehicle_name text,owner_base_price integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT b.booking_code,b.service_date,b.status::text,u.vehicle_name,u.owner_base_price
 FROM public.fleet_booking_units u JOIN public.bookings b ON b.id=u.booking_id
 WHERE public.fleet_actor_is('owner') AND u.owner_id=auth.uid()
 ORDER BY b.service_date DESC,b.id,u.vehicle_id LIMIT 200
$$;
REVOKE ALL ON FUNCTION public.get_my_fleet_trips() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_fleet_trips() TO authenticated;
