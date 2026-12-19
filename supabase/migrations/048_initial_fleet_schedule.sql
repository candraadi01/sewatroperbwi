-- Apply the selected dates in the same transaction as the new publication.
CREATE FUNCTION public.save_fleet_submission_with_days(
  p_id uuid,p_details jsonb,p_action text,p_sale integer,p_reason text,
  p_colors text[],p_start date,p_end date,p_kind text,p_note text,p_dates date[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE vehicle_id uuid;
BEGIN
  IF p_action NOT IN ('draft','submit','owner_edit') THEN RAISE EXCEPTION 'Invalid publication action'; END IF;
  vehicle_id := public.save_fleet_submission(p_id,p_details,p_action,p_sale,p_reason,p_colors,p_start,p_end,p_kind,p_note);
  IF cardinality(p_dates)>0 THEN
    PERFORM public.set_fleet_selected_days(vehicle_id,p_dates,p_kind,p_note);
  END IF;
  RETURN vehicle_id;
END $$;
REVOKE ALL ON FUNCTION public.save_fleet_submission_with_days(uuid,jsonb,text,integer,text,text[],date,date,text,text,date[]) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.save_fleet_submission_with_days(uuid,jsonb,text,integer,text,text[],date,date,text,text,date[]) TO authenticated;
