-- Contract only after the deployed application successfully uses both guarded payout RPCs.
REVOKE INSERT, UPDATE ON public.payout_requests FROM PUBLIC, anon, authenticated;
DO $$
DECLARE columns text;
BEGIN
 SELECT string_agg(quote_ident(attname), ', ' ORDER BY attnum) INTO columns FROM pg_attribute
 WHERE attrelid='public.payout_requests'::regclass AND attnum>0 AND NOT attisdropped;
 EXECUTE format('REVOKE INSERT (%1$s), UPDATE (%1$s) ON public.payout_requests FROM PUBLIC, anon, authenticated',columns);
 IF has_any_column_privilege('authenticated','public.payout_requests','INSERT,UPDATE')
    OR has_any_column_privilege('anon','public.payout_requests','INSERT,UPDATE')
 THEN RAISE EXCEPTION 'Legacy payout write privileges remain through inherited roles'; END IF;
END $$;
-- Old webhook callers still reach the same verification rules after cutover.
CREATE OR REPLACE FUNCTION public.apply_midtrans_event(p jsonb) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public.apply_midtrans_event_with_deadline(p)
$$;
REVOKE ALL ON FUNCTION public.apply_midtrans_event(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_midtrans_event(jsonb) TO service_role;
