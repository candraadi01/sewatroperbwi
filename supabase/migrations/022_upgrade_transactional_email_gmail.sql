-- Upgrade the original Cloud 021 outbox to Gmail SMTP without replaying 021.
-- Apply after verifying the 018 payment contract and 019/020 production gates.
-- Run this migration as a single transaction using a targeted migration procedure.

DO $preflight$
DECLARE
  webhook_body text;
BEGIN
  IF to_regclass('public.transactional_email_outbox') IS NULL THEN
    RAISE EXCEPTION 'Missing transactional email outbox from 021';
  END IF;

  SELECT prosrc INTO webhook_body FROM pg_proc
  WHERE oid = to_regprocedure('public.apply_midtrans_event(jsonb)');
  IF webhook_body IS NULL OR strpos(webhook_body, 'Midtrans verified') = 0
     OR NOT has_function_privilege('service_role', 'public.apply_midtrans_event(jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.apply_midtrans_event(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.apply_midtrans_event(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Verify the backend-only 018 Midtrans payment contract before upgrading email';
  END IF;
END;
$preflight$;

CREATE TABLE IF NOT EXISTS public.email_notification_settings (
  setting_key text PRIMARY KEY,
  enabled boolean NOT NULL
);

INSERT INTO public.email_notification_settings (setting_key, enabled) VALUES
  ('all', false), ('buyer_booking', true), ('buyer_payment', true),
  ('admin_booking', true), ('admin_payment', true), ('admin_payout', true), ('owner_payout', true)
ON CONFLICT (setting_key) DO NOTHING;

ALTER TABLE public.transactional_email_outbox
  ADD COLUMN IF NOT EXISTS setting_key text REFERENCES public.email_notification_settings(setting_key),
  ADD COLUMN IF NOT EXISTS started_at timestamptz,
  ADD COLUMN IF NOT EXISTS needs_review_at timestamptz;

-- Old pending rows have an unknown delivery history. Keep them visible and stop replay.
UPDATE public.transactional_email_outbox
SET setting_key = CASE
      WHEN recipient_role = 'owner' THEN 'owner_payout'
      WHEN recipient_role = 'admin' AND event_key LIKE 'payout:%' THEN 'admin_payout'
      WHEN recipient_role = 'admin' AND event_key LIKE 'booking:%:paid:%' THEN 'admin_payment'
      WHEN recipient_role = 'admin' THEN 'admin_booking'
      WHEN event_key LIKE 'booking:%:paid:%' THEN 'buyer_payment'
      ELSE 'buyer_booking'
    END,
    needs_review_at = CASE WHEN sent_at IS NULL AND failed_at IS NULL THEN now() ELSE needs_review_at END,
    last_error = CASE WHEN sent_at IS NULL AND failed_at IS NULL THEN 'legacy_delivery_unconfirmed' ELSE last_error END
WHERE setting_key IS NULL;

ALTER TABLE public.transactional_email_outbox ALTER COLUMN setting_key SET NOT NULL;

ALTER TABLE public.email_notification_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_notification_settings FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.email_notification_settings TO authenticated;
DROP POLICY IF EXISTS email_settings_admin_read ON public.email_notification_settings;
CREATE POLICY email_settings_admin_read ON public.email_notification_settings FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND account_status::text = 'active'
  ));

ALTER TABLE public.transactional_email_outbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transactional_email_outbox FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT (id, subject, recipient_role, created_at, available_at, started_at, sent_at, failed_at, needs_review_at, attempts, last_error)
  ON public.transactional_email_outbox TO authenticated;
DROP POLICY IF EXISTS email_outbox_admin_read ON public.transactional_email_outbox;
CREATE POLICY email_outbox_admin_read ON public.transactional_email_outbox FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'admin') AND EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND account_status::text = 'active'
  ));
GRANT SELECT, UPDATE (started_at, sent_at, failed_at, needs_review_at, available_at, last_error)
  ON public.transactional_email_outbox TO service_role;
CREATE INDEX IF NOT EXISTS transactional_email_history_idx ON public.transactional_email_outbox (created_at DESC);
DROP INDEX IF EXISTS public.transactional_email_pending_idx;
CREATE INDEX transactional_email_pending_idx ON public.transactional_email_outbox (available_at)
  WHERE sent_at IS NULL AND failed_at IS NULL AND needs_review_at IS NULL;

CREATE OR REPLACE FUNCTION public.save_email_notification_settings(p_enabled text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin') IS NOT TRUE OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND account_status::text = 'active'
  ) THEN RAISE EXCEPTION 'Akses Admin diperlukan' USING ERRCODE = '42501'; END IF;

  IF p_enabled IS NULL OR EXISTS (
    SELECT 1 FROM unnest(p_enabled) AS keys(key)
    WHERE key IS NULL OR NOT EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key = key)
  ) THEN RAISE EXCEPTION 'Pengaturan email tidak valid' USING ERRCODE = '22023'; END IF;

  UPDATE public.email_notification_settings SET enabled = setting_key = ANY(p_enabled);
END;
$$;
REVOKE ALL ON FUNCTION public.save_email_notification_settings(text[]) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_email_notification_settings(text[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_transactional_email() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  event_key text;
  recipient uuid;
  audience text;
  subject_text text;
  message_text text;
  target text;
  booking_code text;
  admin_subject text;
  admin_message text;
  audience_setting text;
  admin_setting text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key = 'all' AND enabled) THEN
    RETURN NEW;
  END IF;

  IF TG_TABLE_NAME = 'bookings' THEN
    booking_code := NEW.booking_code;
    recipient := NEW.user_id;
    audience := 'buyer';
    audience_setting := 'buyer_booking';
    target := '/pesanan/' || booking_code;
    event_key := 'booking:' || NEW.id::text || ':';

    IF TG_OP = 'INSERT' THEN
      IF NEW.status::text <> 'pending_review' THEN RETURN NEW; END IF;
      event_key := event_key || 'submitted';
      admin_subject := 'Pengajuan baru ' || booking_code;
      admin_message := 'Periksa ketersediaan armada dan tinjau pengajuan di portal Admin.';
      admin_setting := 'admin_booking';
      subject_text := 'Pengajuan diterima ' || booking_code;
      message_text := 'Pengajuan Anda sudah tercatat. Admin akan mengecek ketersediaan armada. Pembayaran tersedia setelah pesanan disetujui.';
    ELSIF NEW.amount_paid > OLD.amount_paid
      AND NEW.status::text IN ('payment_received', 'confirmed', 'in_progress', 'completed')
      AND EXISTS (
        SELECT 1 FROM public.payment_ledger AS ledger
        WHERE ledger.booking_id = NEW.id AND ledger.entry_type = 'payment'
          AND ledger.description = 'Midtrans verified' AND ledger.created_at = now()
          AND ledger.balance_after = NEW.amount_paid AND ledger.amount = NEW.amount_paid - OLD.amount_paid
      ) THEN
      event_key := event_key || 'paid:' || NEW.amount_paid::text;
      audience_setting := 'buyer_payment';
      IF NEW.outstanding = 0 THEN
        subject_text := 'Pembayaran lunas ' || booking_code;
        message_text := 'Pembayaran Anda telah lunas. Buka pesanan untuk melihat nota dan rincian perjalanan.';
      ELSE
        subject_text := 'DP diterima ' || booking_code;
        message_text := 'Uang muka Anda telah diterima. Buka pesanan untuk melihat nota dan sisa pembayaran.';
      END IF;
      admin_subject := subject_text;
      admin_message := 'Pembayaran pelanggan sudah tercatat. Buka portal Admin untuk melihat rincian pesanan.';
      admin_setting := 'admin_payment';
    ELSIF OLD.status::text = 'pending_review' AND NEW.status::text = 'approved' THEN
      event_key := event_key || 'approved';
      subject_text := 'Pesanan disetujui ' || booking_code;
      message_text := 'Admin menyetujui pengajuan Anda. Buka pesanan untuk melihat tenggat dan memilih pembayaran DP atau lunas.';
    ELSIF OLD.status::text = 'pending_review' AND NEW.status::text IN ('cancelled_by_admin', 'rejected') THEN
      event_key := event_key || 'rejected';
      subject_text := 'Pengajuan tidak disetujui ' || booking_code;
      message_text := 'Admin tidak dapat menyetujui pengajuan ini. Buka pesanan untuk melihat keterangannya.';
    ELSE
      RETURN NEW;
    END IF;
  ELSIF TG_TABLE_NAME = 'payout_requests' THEN
    event_key := 'payout:' || NEW.id::text || ':' || NEW.status;
    IF TG_OP = 'INSERT' THEN
      IF NEW.status <> 'pending' THEN RETURN NEW; END IF;
      admin_subject := 'Permohonan pencairan baru';
      admin_message := 'Mitra mengajukan pencairan. Tinjau permohonannya di portal Admin.';
      admin_setting := 'admin_payout';
    ELSE
      IF NEW.status = OLD.status THEN RETURN NEW; END IF;
      CASE NEW.status
        WHEN 'approved' THEN subject_text := 'Pencairan dana disetujui';
        WHEN 'rejected' THEN subject_text := 'Pencairan dana tidak disetujui';
        WHEN 'transferred' THEN subject_text := 'Dana pencairan telah ditransfer';
        ELSE RETURN NEW;
      END CASE;
      recipient := NEW.owner_id;
      audience := 'owner';
      audience_setting := 'owner_payout';
      target := '/owner/tarik-dana';
      message_text := 'Status permohonan pencairan Anda diperbarui. Buka portal Owner untuk melihat rinciannya.';
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  INSERT INTO public.transactional_email_outbox (event_key, recipient_id, recipient_role, setting_key, subject, body, target_path)
  SELECT event_key, profile.id, audience, audience_setting, subject_text, message_text, target
  FROM public.profiles AS profile WHERE profile.id = recipient
    AND EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key = audience_setting AND enabled)
  ON CONFLICT DO NOTHING;
  IF admin_subject IS NOT NULL THEN
    INSERT INTO public.transactional_email_outbox (event_key, recipient_id, recipient_role, setting_key, subject, body, target_path)
    SELECT event_key, roles.user_id, 'admin', admin_setting, admin_subject, admin_message,
      CASE WHEN admin_setting = 'admin_payout' THEN '/admin/penarikan' ELSE '/admin/pesanan' END
    FROM public.user_roles AS roles JOIN public.profiles AS profile ON profile.id = roles.user_id
    WHERE roles.role::text = 'admin' AND profile.account_status::text = 'active'
      AND EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key = admin_setting AND enabled)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Never abort a booking, credit or payout because the notification queue is unavailable.
  RAISE WARNING 'Notification enqueue failed (%).', SQLSTATE;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enqueue_transactional_email() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS bookings_transactional_email ON public.bookings;
CREATE TRIGGER bookings_transactional_email
  AFTER INSERT OR UPDATE OF status, amount_paid ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_transactional_email();
DROP TRIGGER IF EXISTS payouts_transactional_email ON public.payout_requests;
CREATE TRIGGER payouts_transactional_email
  AFTER INSERT OR UPDATE OF status ON public.payout_requests
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_transactional_email();

CREATE OR REPLACE FUNCTION public.claim_transactional_emails()
RETURNS TABLE (id uuid, attempts integer, email text, subject text, body text, target_path text)
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.transactional_email_outbox AS queued
  SET needs_review_at = now(), last_error = 'smtp_result_unknown'
  WHERE queued.sent_at IS NULL AND queued.failed_at IS NULL AND queued.needs_review_at IS NULL
    AND queued.started_at IS NOT NULL AND queued.available_at <= now();

  UPDATE public.transactional_email_outbox AS queued
  SET failed_at = now(), last_error = coalesce(queued.last_error, 'retry_window_closed')
  WHERE queued.sent_at IS NULL AND queued.failed_at IS NULL AND queued.available_at <= now()
    AND queued.needs_review_at IS NULL AND queued.started_at IS NULL
    AND (queued.attempts >= 6 OR queued.created_at < now() - interval '23 hours');

  WITH selected AS (
    SELECT queued.id, account.email::text AS email
    FROM public.transactional_email_outbox AS queued
    JOIN auth.users AS account ON account.id = queued.recipient_id
    JOIN public.profiles AS profile ON profile.id = account.id
    JOIN public.email_notification_settings AS category ON category.setting_key = queued.setting_key AND category.enabled
    WHERE queued.sent_at IS NULL AND queued.failed_at IS NULL AND queued.available_at <= now()
      AND queued.needs_review_at IS NULL AND queued.started_at IS NULL
      AND EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key = 'all' AND enabled)
      AND account.email_confirmed_at IS NOT NULL AND account.email <> '' AND profile.account_status::text = 'active'
      AND (queued.recipient_role = 'buyer' OR EXISTS (
        SELECT 1 FROM public.user_roles AS assigned
        WHERE assigned.user_id = account.id AND assigned.role::text = queued.recipient_role
      ))
    ORDER BY queued.available_at, queued.id
    LIMIT 3 FOR UPDATE OF queued SKIP LOCKED
  )
  UPDATE public.transactional_email_outbox AS queued
  SET attempts = queued.attempts + 1, available_at = now() + interval '5 minutes'
  FROM selected WHERE queued.id = selected.id
  RETURNING queued.id, queued.attempts, selected.email, queued.subject, queued.body, queued.target_path;
$$;
REVOKE ALL ON FUNCTION public.claim_transactional_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_transactional_emails() TO service_role;

