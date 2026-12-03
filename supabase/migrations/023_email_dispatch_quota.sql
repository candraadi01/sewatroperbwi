-- Apply with dispatch paused. Pre-existing unsent notices remain visible for manual review.
UPDATE public.email_notification_settings SET enabled = false WHERE setting_key = 'all';

ALTER TABLE public.transactional_email_outbox ADD COLUMN claimed_at timestamptz;

UPDATE public.transactional_email_outbox
SET needs_review_at = coalesce(needs_review_at, clock_timestamp()),
    last_error = 'pre_activation_hold'
WHERE sent_at IS NULL AND failed_at IS NULL;

CREATE INDEX transactional_email_sent_at_idx ON public.transactional_email_outbox (sent_at)
  WHERE sent_at IS NOT NULL;
CREATE INDEX transactional_email_pending_lease_idx ON public.transactional_email_outbox (claimed_at, started_at)
  WHERE sent_at IS NULL AND failed_at IS NULL;
CREATE INDEX transactional_email_booking_order_idx ON public.transactional_email_outbox
  (recipient_id, recipient_role, (split_part(event_key, ':', 2)))
  WHERE event_key LIKE 'booking:%' AND sent_at IS NULL AND failed_at IS NULL;

CREATE FUNCTION public.email_delivery_slots_used(p_at timestamptz) RETURNS integer
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT count(*)::integer
  FROM public.transactional_email_outbox AS o
  WHERE o.sent_at > p_at - interval '24 hours'
    OR (o.sent_at IS NULL AND o.failed_at IS NULL AND (
      -- Reserve room until the lease ends. Uncertain SMTP outcomes retain a slot for
      -- 24 hours after the latest possible delivery during that lease.
      o.started_at > p_at - interval '24 hours 5 minutes'
      OR (o.needs_review_at IS NULL AND o.available_at > p_at AND o.claimed_at > p_at - interval '5 minutes')
    ));
$$;
REVOKE ALL ON FUNCTION public.email_delivery_slots_used(timestamptz) FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION public.get_email_delivery_quota() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF public.has_role(auth.uid(), 'admin') IS NOT TRUE OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND account_status::text = 'active'
  ) THEN RAISE EXCEPTION 'Akses Admin diperlukan' USING ERRCODE = '42501'; END IF;

  RETURN jsonb_build_object('used', public.email_delivery_slots_used(statement_timestamp()), 'limit', 250);
END;
$$;
REVOKE ALL ON FUNCTION public.get_email_delivery_quota() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_email_delivery_quota() TO authenticated;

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
            OR (split_part(earlier.event_key, ':', 3) IN ('approved', 'rejected') AND split_part(q.event_key, ':', 3) = 'paid')
            OR (split_part(earlier.event_key, ':', 3) = 'paid' AND split_part(q.event_key, ':', 3) = 'paid'
              AND (earlier.created_at, length(split_part(earlier.event_key, ':', 4)), earlier.event_key)
                < (q.created_at, length(split_part(q.event_key, ':', 4)), q.event_key))
          )
      ))
    ORDER BY
      CASE WHEN q.setting_key IN ('buyer_booking', 'admin_booking', 'buyer_payment', 'admin_payment') THEN 0 ELSE 1 END,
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
