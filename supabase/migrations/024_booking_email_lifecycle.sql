-- Categories start disabled so existing Production behavior stays intact after migration.
INSERT INTO public.email_notification_settings (setting_key, enabled) VALUES
 ('buyer_payment_due', false), ('buyer_trip_reminder', false), ('admin_trip_reminder', false),
 ('buyer_trip_change', false), ('admin_trip_change', false),
 ('buyer_trip_cancelled', false), ('admin_trip_cancelled', false);

ALTER TABLE public.transactional_email_outbox
  ADD COLUMN notice_booking_id uuid,
  ADD COLUMN notice_kind text,
  ADD COLUMN notice_deadline timestamptz,
  ADD COLUMN notice_invoice_id uuid,
  ADD COLUMN notice_trip_date date,
  ADD COLUMN notice_trip_time time;

CREATE INDEX transactional_email_notice_pending_idx
  ON public.transactional_email_outbox (notice_booking_id, notice_kind)
  WHERE notice_booking_id IS NOT NULL AND sent_at IS NULL AND failed_at IS NULL;
CREATE INDEX payment_attempts_email_due_idx ON public.payment_attempts (expires_at, booking_id)
  WHERE status = 'pending' AND purpose IN ('dp','full','balance') AND expires_at IS NOT NULL;
CREATE INDEX bookings_email_tomorrow_idx ON public.bookings (service_date)
  WHERE status = 'confirmed';

CREATE FUNCTION public.queue_booking_email_notice(
  p_booking public.bookings, p_kind text, p_key text, p_buyer_category text, p_admin_category text,
  p_subject text, p_body text, p_deadline timestamptz DEFAULT NULL, p_invoice_id uuid DEFAULT NULL
) RETURNS void
LANGUAGE sql SET search_path = '' AS $$
  INSERT INTO public.transactional_email_outbox AS existing (
    event_key, recipient_id, recipient_role, setting_key, subject, body, target_path,
    notice_booking_id, notice_kind, notice_deadline, notice_invoice_id, notice_trip_date, notice_trip_time
  )
  SELECT 'booking:' || (p_booking).id::text || ':' || p_kind || ':' || p_key,
    recipients.id, recipients.role, recipients.category, p_subject || ' ' || (p_booking).booking_code, p_body,
    CASE WHEN recipients.role = 'buyer' THEN '/pesanan/' || (p_booking).booking_code ELSE '/admin/pesanan' END,
    (p_booking).id, p_kind, p_deadline, p_invoice_id, (p_booking).service_date, (p_booking).start_time
  FROM (
    SELECT (p_booking).user_id AS id, 'buyer'::text AS role, p_buyer_category AS category
    UNION ALL
    SELECT r.user_id, 'admin', p_admin_category
    FROM public.user_roles AS r WHERE r.role::text = 'admin' AND p_admin_category IS NOT NULL
  ) AS recipients
  JOIN public.email_notification_settings AS s ON s.setting_key = recipients.category AND s.enabled
  JOIN public.profiles AS p ON p.id = recipients.id AND p.account_status::text = 'active'
  ON CONFLICT (event_key, recipient_id, recipient_role) DO UPDATE
  SET notice_deadline = EXCLUDED.notice_deadline,
      failed_at = NULL,
      last_error = CASE WHEN existing.failed_at IS NOT NULL THEN NULL ELSE existing.last_error END
  WHERE EXCLUDED.notice_kind = 'payment_due'
    AND existing.notice_deadline IS DISTINCT FROM EXCLUDED.notice_deadline
    AND existing.sent_at IS NULL AND existing.started_at IS NULL AND existing.needs_review_at IS NULL
    AND existing.attempts < 6
    AND (existing.failed_at IS NULL OR existing.last_error = 'notice_irrelevant');
$$;
REVOKE ALL ON FUNCTION public.queue_booking_email_notice(public.bookings,text,text,text,text,text,text,timestamptz,uuid) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.booking_email_payment_deadline(p_booking public.bookings, p_invoice public.payment_attempts)
RETURNS timestamptz LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE
    WHEN (p_invoice).status <> 'pending' OR (p_booking).outstanding < 1 THEN NULL
    WHEN (p_invoice).purpose IN ('dp','full')
      AND (p_booking).status IN ('approved','pending_payment') AND (p_booking).amount_paid = 0
      AND (p_booking).approval_expires_at IS NOT NULL
      THEN least((p_invoice).expires_at, (p_booking).approval_expires_at)
    WHEN (p_invoice).purpose = 'balance' AND (p_booking).status IN ('payment_received','confirmed','in_progress')
      AND (p_booking).amount_paid > 0 AND (p_invoice).expected_amount = (p_booking).outstanding
      THEN (p_invoice).expires_at
    ELSE NULL
  END;
$$;
REVOKE ALL ON FUNCTION public.booking_email_payment_deadline(public.bookings,public.payment_attempts) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.enqueue_scheduled_booking_email_notices(p_now timestamptz) RETURNS void
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  booking public.bookings;
  invoice record;
  local_now timestamp := p_now AT TIME ZONE 'Asia/Jakarta';
BEGIN
  IF EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key='buyer_payment_due' AND enabled) THEN
    FOR invoice IN
      SELECT b AS booking, a.id, a.purpose, public.booking_email_payment_deadline(b,a) AS deadline
      FROM public.payment_attempts AS a
      JOIN public.bookings AS b ON b.id = a.booking_id
      WHERE a.status = 'pending' AND a.purpose IN ('dp','full','balance')
        AND ((a.expires_at > p_now AND a.expires_at <= p_now + interval '3 hours')
          OR (a.purpose IN ('dp','full') AND b.approval_expires_at > p_now
            AND b.approval_expires_at <= p_now + interval '3 hours'))
    LOOP
      IF invoice.deadline IS NULL OR invoice.deadline <= p_now OR invoice.deadline > p_now + interval '3 hours' THEN
        CONTINUE;
      END IF;
      PERFORM public.queue_booking_email_notice(invoice.booking, 'payment_due',
        invoice.id::text, 'buyer_payment_due', NULL,
        CASE WHEN invoice.purpose = 'balance' THEN 'Pengingat tenggat pelunasan' ELSE 'Pengingat tenggat pembayaran' END,
        'Tenggat tagihan sudah dekat. Buka pesanan untuk melihat batas pembayaran terbaru dalam WIB.',
        invoice.deadline, invoice.id);
    END LOOP;
  END IF;

  IF local_now::time >= time '08:00' AND EXISTS (
    SELECT 1 FROM public.email_notification_settings WHERE setting_key IN ('buyer_trip_reminder','admin_trip_reminder') AND enabled
  ) THEN
    FOR booking IN SELECT b.* FROM public.bookings AS b
      WHERE b.status = 'confirmed' AND b.service_date = local_now::date + 1
    LOOP
      PERFORM public.queue_booking_email_notice(booking, 'trip_reminder', booking.service_date::text,
        'buyer_trip_reminder', 'admin_trip_reminder', 'Pengingat perjalanan H-1',
        'Perjalanan telah dikonfirmasi untuk ' || to_char(booking.service_date,'DD/MM/YYYY') ||
          '. Buka portal untuk memeriksa jam keberangkatan dan rincian penjemputan terbaru dalam WIB.');
    END LOOP;
  END IF;
END;
$$;
REVOKE ALL ON FUNCTION public.enqueue_scheduled_booking_email_notices(timestamptz) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.booking_email_notice_relevant(p_email public.transactional_email_outbox, p_now timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce((
    SELECT CASE (p_email).notice_kind
      WHEN 'payment_due' THEN EXISTS (
        SELECT 1 FROM public.payment_attempts AS a WHERE a.id = (p_email).notice_invoice_id AND a.booking_id = b.id
          AND public.booking_email_payment_deadline(b,a) BETWEEN p_now AND p_now + interval '3 hours'
          AND public.booking_email_payment_deadline(b,a) > p_now
      )
      WHEN 'trip_reminder' THEN b.status = 'confirmed' AND b.service_date = (p_email).notice_trip_date
        AND b.service_date = (p_now AT TIME ZONE 'Asia/Jakarta')::date + 1
        AND (p_now AT TIME ZONE 'Asia/Jakarta')::time >= time '08:00'
      WHEN 'schedule_changed' THEN b.status IN ('approved','pending_payment','payment_received','confirmed')
        AND b.service_date = (p_email).notice_trip_date AND b.start_time = (p_email).notice_trip_time
        AND (b.service_date + b.start_time) AT TIME ZONE 'Asia/Jakarta' > p_now
      WHEN 'cancelled' THEN b.status IN ('cancelled_by_admin','cancelled_by_buyer','refund_pending','refunded')
      ELSE false
    END
    FROM public.bookings AS b WHERE b.id = (p_email).notice_booking_id
      AND ((p_email).recipient_role <> 'buyer' OR b.user_id = (p_email).recipient_id)
  ), false);
$$;
REVOKE ALL ON FUNCTION public.booking_email_notice_relevant(public.transactional_email_outbox,timestamptz) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.enqueue_booking_schedule_or_cancellation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key='all' AND enabled) THEN RETURN NEW; END IF;

  IF NEW.status IN ('cancelled_by_admin','cancelled_by_buyer')
    AND OLD.status NOT IN ('cancelled_by_admin','cancelled_by_buyer','refund_pending','refunded')
    AND NOT (OLD.status::text = 'pending_review' AND NEW.status = 'cancelled_by_admin')
  THEN
    PERFORM public.queue_booking_email_notice(NEW, 'cancelled', 'v1', 'buyer_trip_cancelled', 'admin_trip_cancelled',
      'Booking dibatalkan', 'Booking ini telah dibatalkan. Buka portal untuk melihat status dan rincian pesanan.');
  ELSIF (OLD.service_date, OLD.start_time) IS DISTINCT FROM (NEW.service_date, NEW.start_time)
    AND NEW.status IN ('approved','pending_payment','payment_received','confirmed')
    AND OLD.approved_at IS DISTINCT FROM transaction_timestamp()
    AND (NEW.service_date + NEW.start_time) AT TIME ZONE 'Asia/Jakarta' > clock_timestamp()
  THEN
    -- A superseded change must stay retired even if a later update restores an old time.
    UPDATE public.transactional_email_outbox
    SET failed_at = clock_timestamp(), last_error = 'notice_superseded'
    WHERE notice_booking_id = NEW.id AND notice_kind = 'schedule_changed'
      AND sent_at IS NULL AND failed_at IS NULL AND needs_review_at IS NULL AND started_at IS NULL;

    PERFORM public.queue_booking_email_notice(NEW, 'schedule_changed', gen_random_uuid()::text,
      'buyer_trip_change', 'admin_trip_change', 'Jadwal perjalanan berubah',
      'Jadwal terbaru adalah ' || to_char(NEW.service_date + NEW.start_time,'DD/MM/YYYY HH24:MI') ||
      ' WIB. Buka portal untuk melihat rincian terbaru.');
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'Booking email notice enqueue failed (%).', SQLSTATE;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enqueue_booking_schedule_or_cancellation() FROM PUBLIC, anon, authenticated, service_role;
CREATE TRIGGER bookings_email_schedule_and_cancellation
  AFTER UPDATE OF status, service_date, start_time ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.enqueue_booking_schedule_or_cancellation();

CREATE FUNCTION public.start_transactional_email(p_id uuid, p_attempts integer) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  queued public.transactional_email_outbox;
  checked_at timestamptz;
BEGIN
  SELECT q.* INTO queued FROM public.transactional_email_outbox AS q WHERE q.id = p_id;
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF queued.notice_booking_id IS NOT NULL THEN
    -- Booking updates take this lock before their trigger can update the outbox.
    PERFORM 1 FROM public.bookings WHERE id = queued.notice_booking_id FOR SHARE;
    IF queued.notice_kind = 'payment_due' THEN
      PERFORM 1 FROM public.payment_attempts
      WHERE id = queued.notice_invoice_id AND booking_id = queued.notice_booking_id FOR SHARE;
    END IF;
  END IF;
  checked_at := clock_timestamp();

  IF queued.notice_kind IS NOT NULL AND NOT public.booking_email_notice_relevant(queued, checked_at) THEN
    UPDATE public.transactional_email_outbox AS q
    SET failed_at = checked_at, last_error = 'notice_irrelevant'
    WHERE q.id = p_id AND q.attempts = p_attempts AND q.sent_at IS NULL AND q.failed_at IS NULL
      AND q.needs_review_at IS NULL AND q.started_at IS NULL;
    RETURN NULL;
  END IF;

  UPDATE public.transactional_email_outbox AS q SET started_at = checked_at
  WHERE q.id = p_id AND q.attempts = p_attempts AND q.available_at > checked_at
    AND q.claimed_at IS NOT NULL AND q.started_at IS NULL AND q.sent_at IS NULL
    AND q.failed_at IS NULL AND q.needs_review_at IS NULL
    AND EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key='all' AND enabled)
    AND EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key=q.setting_key AND enabled);
  RETURN CASE WHEN FOUND THEN checked_at ELSE NULL END;
END;
$$;
REVOKE ALL ON FUNCTION public.start_transactional_email(uuid,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.start_transactional_email(uuid,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_transactional_emails()
RETURNS TABLE (id uuid, attempts integer, email text, subject text, body text, target_path text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  claimed_on timestamptz;
  remaining integer;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.email_notification_settings WHERE setting_key = 'all' AND enabled) THEN
    RETURN;
  END IF;

  -- Read a fresh quota snapshot after the previous claimant commits.
  IF current_setting('transaction_isolation') <> 'read committed' THEN
    RAISE EXCEPTION 'Email claims require READ COMMITTED';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('sewatroper:transactional-email:quota', 0));
  claimed_on := clock_timestamp();

  UPDATE public.transactional_email_outbox AS o
  SET needs_review_at = claimed_on, last_error = 'smtp_result_unknown'
  WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.needs_review_at IS NULL
    AND o.started_at IS NOT NULL AND o.available_at <= claimed_on;

  UPDATE public.transactional_email_outbox AS o
  SET failed_at = claimed_on, last_error = coalesce(o.last_error, 'retry_window_closed')
  WHERE o.sent_at IS NULL AND o.failed_at IS NULL AND o.needs_review_at IS NULL
    AND o.started_at IS NULL AND o.available_at <= claimed_on AND o.attempts >= 6;

  PERFORM public.enqueue_scheduled_booking_email_notices(claimed_on);

  UPDATE public.transactional_email_outbox AS o
  SET failed_at = claimed_on, last_error = 'notice_irrelevant'
  WHERE o.notice_booking_id IS NOT NULL AND o.sent_at IS NULL AND o.failed_at IS NULL
    AND o.needs_review_at IS NULL AND o.started_at IS NULL
    AND NOT public.booking_email_notice_relevant(o, claimed_on);

  remaining := greatest(0, 250 - public.email_delivery_slots_used(claimed_on));
  IF remaining = 0 THEN RETURN; END IF;

  RETURN QUERY
  WITH selected AS (
    SELECT q.id, account.email::text AS email
    FROM public.transactional_email_outbox AS q
    JOIN auth.users AS account ON account.id = q.recipient_id
    JOIN public.profiles AS profile ON profile.id = account.id
    JOIN public.email_notification_settings AS category ON category.setting_key = q.setting_key AND category.enabled
    WHERE q.sent_at IS NULL AND q.failed_at IS NULL AND q.needs_review_at IS NULL
      AND q.started_at IS NULL AND q.available_at <= claimed_on
      AND account.email_confirmed_at IS NOT NULL AND account.email <> '' AND profile.account_status::text = 'active'
      AND (q.recipient_role = 'buyer' OR EXISTS (
        SELECT 1 FROM public.user_roles AS assigned
        WHERE assigned.user_id = account.id AND assigned.role::text = q.recipient_role
      ))
      AND (q.event_key NOT LIKE 'booking:%' OR NOT EXISTS (
        SELECT 1 FROM public.transactional_email_outbox AS earlier
        WHERE earlier.event_key LIKE 'booking:%'
          AND split_part(earlier.event_key, ':', 2) = split_part(q.event_key, ':', 2)
          AND earlier.recipient_id = q.recipient_id AND earlier.recipient_role = q.recipient_role
          AND earlier.sent_at IS NULL AND earlier.failed_at IS NULL
          AND earlier.last_error IS DISTINCT FROM 'pre_activation_hold'
          AND (
            (split_part(earlier.event_key, ':', 3) = 'submitted' AND split_part(q.event_key, ':', 3) <> 'submitted')
            OR (split_part(earlier.event_key, ':', 3) IN ('approved', 'rejected') AND split_part(q.event_key, ':', 3) IN ('paid','payment_due'))
            OR (split_part(earlier.event_key, ':', 3) = 'paid' AND split_part(q.event_key, ':', 3) = 'paid'
              AND (earlier.created_at, length(split_part(earlier.event_key, ':', 4)), earlier.event_key)
                < (q.created_at, length(split_part(q.event_key, ':', 4)), q.event_key))
          )
      ))
    ORDER BY
      CASE WHEN q.setting_key IN ('buyer_booking','admin_booking','buyer_payment','admin_payment',
        'buyer_payment_due','buyer_trip_reminder','admin_trip_reminder','buyer_trip_change','admin_trip_change',
        'buyer_trip_cancelled','admin_trip_cancelled') THEN 0 ELSE 1 END,
      q.created_at, q.available_at, q.id
    LIMIT least(3, remaining) FOR UPDATE OF q SKIP LOCKED
  )
  UPDATE public.transactional_email_outbox AS o
  SET attempts = o.attempts + 1, claimed_at = claimed_on, available_at = claimed_on + interval '5 minutes'
  FROM selected WHERE o.id = selected.id
  RETURNING o.id, o.attempts, selected.email, o.subject, o.body, o.target_path;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_transactional_emails() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_transactional_emails() TO service_role;
