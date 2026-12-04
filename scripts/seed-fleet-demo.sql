-- Demo fleet only. Run in an isolated test DB or after a reviewed Sandbox cutover.
-- Optional override goes immediately after BEGIN and before DO.
-- SELECT set_config('app.fleet_demo_owner','<existing-owner-uuid>',true);
BEGIN;
DO $seed$
DECLARE
  selected_owner uuid;
  owner_count integer;
  vehicle_id uuid;
  inserted_id uuid;
  v record;
  draft jsonb;
BEGIN
  SELECT count(*),min(p.id::text)::uuid INTO owner_count,selected_owner
  FROM public.profiles p JOIN public.user_roles r ON r.user_id=p.id
  WHERE p.account_status='active' AND r.role='owner'
    AND (nullif(current_setting('app.fleet_demo_owner',true),'') IS NULL
      OR p.id::text=current_setting('app.fleet_demo_owner',true));
  IF owner_count<>1 THEN RAISE EXCEPTION 'Expected exactly one explicitly selected active Owner'; END IF;

  FOR v IN SELECT * FROM (VALUES
    ('olive','Trooper Olive','Isuzu Trooper 4x4','/images/landing/hero-trooper-baluran-hd.webp',6,
      'Kabin nyaman untuk perjalanan keluarga dan wisata alam Banyuwangi. Kabin telah disiapkan dengan sabuk pengaman dan ruang untuk perlengkapan harian.',
      'AC, Sabuk pengaman, Ruang bagasi',750000,900000,'published','personal'),
    ('ridge','Trooper Ridge','Isuzu Trooper 4x4','/images/landing/trooper-baluran-savana.webp',5,
      'Trooper dengan konfigurasi untuk kelompok kecil yang ingin menjelajah kebun, savana, dan destinasi pesisir di Banyuwangi.',
      'AC, Rak bagasi, Perlengkapan perjalanan',700000,850000,'published','maintenance'),
    ('trail','Trooper Trail','Isuzu Trooper 4x4','/images/landing/trooper-baluran-action.webp',6,
      'Kendaraan 4x4 dengan ruang yang lega untuk penumpang dan perlengkapan wisata. Cocok untuk rute kombinasi kota dan pegunungan.',
      'AC, Ruang bagasi',720000,870000,'pending','offline'),
    ('summit','Trooper Summit','Isuzu Trooper 4x4','/images/landing/hero-adventure-trooper.jpg',4,
      'Trooper untuk perjalanan kelompok kecil dan aktivitas fotografi. Tata kabin memberikan ruang tambahan bagi tas dan peralatan.',
      'AC, Sabuk pengaman',680000,820000,'draft','personal')
  ) unit(code,name,model,photo,seats,description,facilities,base,sale,publication,calendar_kind)
  LOOP
    vehicle_id:=md5('trooper-fleet-fixture-v1:'||selected_owner::text||':'||v.code)::uuid;
    draft:=public.fleet_draft(jsonb_build_object('name',v.name,'model',v.model,'photo',v.photo,'seats',v.seats,
      'description',v.description,'facilities',v.facilities,'rental_hours',12,'driver_included',true),v.base);
    INSERT INTO public.fleet_vehicles(id,owner_id,draft,publication_status,is_fixture)
    VALUES(vehicle_id,selected_owner,draft,v.publication,true)
    ON CONFLICT(id) DO NOTHING RETURNING id INTO inserted_id;
    IF inserted_id IS NULL THEN CONTINUE; END IF;
    IF v.publication='published' THEN
      UPDATE public.fleet_vehicles AS fleet SET published=fleet.draft||jsonb_build_object('sale_price',v.sale) WHERE id=inserted_id;
    END IF;
    INSERT INTO public.fleet_calendar_days(vehicle_id,service_date,kind,note)
    VALUES(inserted_id,(now() AT TIME ZONE 'Asia/Jakarta')::date+3,v.calendar_kind,'Fixture Sandbox');
  END LOOP;
END $seed$;
COMMIT;
