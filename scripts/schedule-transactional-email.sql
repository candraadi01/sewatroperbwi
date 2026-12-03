-- Jalankan di SQL Editor setelah migrasi notifikasi, aplikasi, dan dua secret Vault siap.
-- trooper_email_worker_url: https://DOMAIN/api/cron/transactional-email
-- trooper_email_cron_secret: nilai yang sama dengan EMAIL_CRON_SECRET pada server Next.js.
BEGIN;

DO $$
DECLARE
  worker_url text;
  worker_secret text;
  request_queue regclass := to_regclass('net.http_request_queue');
  vault_secrets regclass := to_regclass('vault.decrypted_secrets');
BEGIN
  IF to_regnamespace('cron') IS NULL OR request_queue IS NULL
    OR vault_secrets IS NULL THEN
    RAISE EXCEPTION 'Aktifkan Supabase Cron, pg_net, dan Vault terlebih dahulu';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['anon', 'authenticated']) AS clients(role_name)
    WHERE has_table_privilege(role_name::name, request_queue, 'SELECT')
      OR has_any_column_privilege(role_name::name, request_queue, 'SELECT')
  ) THEN
    RAISE EXCEPTION 'Antrean pg_net dapat dibaca role aplikasi. Tinjau grant sebelum mendaftarkan Cron';
  END IF;

  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY['anon', 'authenticated']) AS clients(role_name)
    WHERE has_table_privilege(role_name::name, vault_secrets, 'SELECT')
      OR has_any_column_privilege(role_name::name, vault_secrets, 'SELECT')
  ) THEN
    RAISE EXCEPTION 'Vault dapat dibaca role aplikasi. Tinjau grant sebelum mendaftarkan Cron';
  END IF;

  SELECT decrypted_secret INTO worker_url FROM vault.decrypted_secrets WHERE name = 'trooper_email_worker_url';
  SELECT decrypted_secret INTO worker_secret FROM vault.decrypted_secrets WHERE name = 'trooper_email_cron_secret';

  IF worker_url IS NULL OR worker_url !~ '^https://[A-Za-z0-9.-]+/api/cron/transactional-email$'
    OR worker_secret IS NULL OR worker_secret !~ '^[A-Za-z0-9_-]{32,}$' THEN
    RAISE EXCEPTION 'URL HTTPS atau secret email di Vault belum valid';
  END IF;
END;
$$;

SELECT cron.schedule('trooper-transactional-email', '* * * * *', $job$
  SELECT net.http_get(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'trooper_email_worker_url'),
    headers := jsonb_build_object(
      'Authorization',
      'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'trooper_email_cron_secret')
    ),
    timeout_milliseconds := 55000
  );
$job$);

COMMIT;