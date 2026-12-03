-- Preserve booking order when enabled, without making disabled booking mail a payment dependency.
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
          -- An opted-out booking category may retain queued messages for later.
          -- It must not block payment mail unless a predecessor is being sent.
          AND (
            q.setting_key NOT IN ('buyer_payment', 'admin_payment', 'buyer_payment_due')
            OR earlier.setting_key NOT IN ('buyer_booking', 'admin_booking')
            OR (earlier.started_at IS NOT NULL AND earlier.available_at > claimed_on
                AND earlier.needs_review_at IS NULL)
            OR EXISTS (
              SELECT 1 FROM public.email_notification_settings AS predecessor_category
              WHERE predecessor_category.setting_key = earlier.setting_key AND predecessor_category.enabled
            )
          )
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
