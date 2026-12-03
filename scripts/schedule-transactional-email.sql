-- Enable pg_cron and the http extension in Supabase before running this script.
-- Store the worker URL and bearer secret in Vault under the names below.
BEGIN;

DO $check$
BEGIN
  IF to_regclass('cron.job') IS NULL OR to_regprocedure('extensions.http(extensions.http_request)') IS NULL THEN
    RAISE EXCEPTION 'Supabase Cron dan ekstensi http harus aktif';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['anon', 'authenticated']) AS app(role_name)
    WHERE has_table_privilege(role_name::name, 'vault.decrypted_secrets', 'SELECT')
      OR has_any_column_privilege(role_name::name, 'vault.decrypted_secrets', 'SELECT')
  ) THEN
    RAISE EXCEPTION 'Vault dapat dibaca role aplikasi';
  END IF;

  IF EXISTS (
    SELECT 1 FROM cron.job
    WHERE jobname IS DISTINCT FROM 'trooper-transactional-email'
      AND (command LIKE '%trooper_email_worker_url%' OR command LIKE '%/api/cron/transactional-email%')
  ) THEN
    RAISE EXCEPTION 'Worker email sudah dijadwalkan dengan nama lain';
  END IF;

  IF (SELECT count(*) FROM cron.job WHERE jobname = 'trooper-transactional-email') > 1 THEN
    RAISE EXCEPTION 'Terdapat jadwal ganda untuk worker email';
  END IF;
END;
$check$;

SELECT cron.schedule('trooper-transactional-email', '* * * * *', $job$
  DO $worker$
  DECLARE
    worker_url text;
    worker_secret text;
    http_status integer;
  BEGIN
    SELECT decrypted_secret INTO STRICT worker_url
    FROM vault.decrypted_secrets WHERE name = 'trooper_email_worker_url';
    SELECT decrypted_secret INTO STRICT worker_secret
    FROM vault.decrypted_secrets WHERE name = 'trooper_email_cron_secret';

    IF worker_url IS DISTINCT FROM 'https://sewatroperbwi.vercel.app/api/cron/transactional-email'
      OR worker_secret IS NULL OR worker_secret !~ '^[A-Za-z0-9_-]{32,}$' THEN
      RAISE EXCEPTION 'Konfigurasi worker di Vault tidak valid';
    END IF;

    SET LOCAL http.curlopt_connecttimeout_ms = '10000';
    SET LOCAL http.curlopt_timeout_ms = '55000';
    SET LOCAL http.curlopt_ssl_verifypeer = '1';
    SET LOCAL http.curlopt_ssl_verifyhost = '2';

    SELECT response.status INTO STRICT http_status
    FROM extensions.http(ROW(
      'GET', worker_url,
      ARRAY[
        extensions.http_header('Authorization', 'Bearer ' || worker_secret),
        extensions.http_header('X-Trooper-Dispatch', 'background')
      ],
      NULL, NULL
    )::extensions.http_request) AS response;

    IF http_status IS DISTINCT FROM 202 THEN
      RAISE EXCEPTION 'Worker email mengembalikan HTTP %', http_status;
    END IF;
  END;
  $worker$;
$job$);

SELECT cron.alter_job(jobid, active := false)
FROM cron.job WHERE jobname = 'trooper-transactional-email';

COMMIT;
