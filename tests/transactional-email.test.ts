import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { emailSiteOrigin, sendTransactionalEmail, type QueuedEmail } from "../src/lib/services/transactional-email";
import { GET as processQueue } from "../src/app/api/cron/transactional-email/route";

const ids = {
  buyer: "00000000-0000-4000-8000-000000000001",
  admin: "00000000-0000-4000-8000-000000000002",
  owner: "00000000-0000-4000-8000-000000000003",
  other: "00000000-0000-4000-8000-000000000004",
};

test("transactional outbox queues the correct recipients exactly once and leases only to the backend", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth, public TO anon, authenticated, service_role;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY REFERENCES auth.users(id), account_status text NOT NULL DEFAULT 'active');
    CREATE TABLE public.user_roles (user_id uuid NOT NULL, role text NOT NULL);
    CREATE FUNCTION public.has_role(person uuid, desired text) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
      SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=person AND role=desired)
    $$;
    CREATE TABLE public.payment_ledger (booking_id uuid, entry_type text, description text, amount integer,
      balance_after integer, created_at timestamptz DEFAULT now());
    CREATE TABLE public.bookings (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid REFERENCES profiles(id),
      booking_code text NOT NULL, status text NOT NULL, amount_paid integer NOT NULL DEFAULT 0, outstanding integer NOT NULL DEFAULT 850000);
    CREATE TABLE public.payout_requests (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid REFERENCES profiles(id), status text NOT NULL DEFAULT 'pending');`);
  const sql = await readFile(new URL("../supabase/migrations/021_transactional_email.sql", import.meta.url), "utf8");
  await db.exec(sql);
  for (const [role, id] of Object.entries(ids)) {
    await db.query("INSERT INTO auth.users VALUES ($1,$2,now())", [id, role + "@example.invalid"]);
    await db.query("INSERT INTO profiles (id) VALUES ($1)", [id]);
    await db.query("INSERT INTO user_roles VALUES ($1,$2)", [id, role === "other" ? "owner" : role]);
  }

  await db.query("INSERT INTO bookings (user_id,booking_code,status) VALUES ($1,'TRP-FIXTURE','pending_review')", [ids.buyer]);
  assert.equal((await db.query("SELECT id FROM transactional_email_outbox")).rows.length, 0);
  await db.exec("DELETE FROM bookings");
  for (const person of [ids.buyer, ids.owner, ids.admin]) {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [person]);
    await db.exec("SET ROLE authenticated");
    const allowed = person === ids.admin;
    assert.equal((await db.query("SELECT setting_key FROM email_notification_settings")).rows.length, allowed ? 7 : 0);
    if (allowed) {
      await assert.rejects(db.query("SELECT save_email_notification_settings(ARRAY['unsupported'])"), /tidak valid/);
      await db.query("SELECT save_email_notification_settings(array_agg(setting_key)) FROM email_notification_settings");
      await assert.rejects(db.query("UPDATE email_notification_settings SET enabled=false"), /permission denied/);
    } else {
      await assert.rejects(db.query("SELECT save_email_notification_settings(ARRAY['all'])"), /Akses Admin/);
    }
    await db.exec("RESET ROLE");
  }
  await db.query("INSERT INTO bookings (user_id,booking_code,status) VALUES ($1,'TRP-FIXTURE','pending_review')", [ids.buyer]);
  const initial = await db.query<{ recipient_role: string }>("SELECT recipient_role FROM transactional_email_outbox ORDER BY recipient_role");
  assert.deepEqual(initial.rows.map((row) => row.recipient_role), ["admin", "buyer"]);

  await db.exec("UPDATE bookings SET status='approved'; UPDATE bookings SET status='approved';");
  await db.exec("UPDATE bookings SET status='payment_received', amount_paid=1000;");
  assert.equal((await db.query("SELECT id FROM transactional_email_outbox")).rows.length, 3);
  await db.exec("UPDATE bookings SET amount_paid=0;");
  await db.exec(`BEGIN;
    INSERT INTO payment_ledger (booking_id,entry_type,description,amount,balance_after)
      SELECT id,'payment','Midtrans verified',255000,255000 FROM bookings;
    UPDATE bookings SET status='payment_received', amount_paid=255000, outstanding=595000;
    COMMIT;`);
  await db.exec(`BEGIN;
    INSERT INTO payment_ledger (booking_id,entry_type,description,amount,balance_after)
      SELECT id,'payment','Midtrans verified',595000,850000 FROM bookings;
    UPDATE bookings SET amount_paid=255000;
    UPDATE bookings SET amount_paid=850000, outstanding=0;
    COMMIT;`);
  await db.query("INSERT INTO bookings (user_id,booking_code,status) VALUES ($1,'TRP-REJECT','pending_review')", [ids.buyer]);
  await db.exec("UPDATE bookings SET status='cancelled_by_admin' WHERE booking_code='TRP-REJECT';");
  await db.query("INSERT INTO payout_requests (owner_id) VALUES ($1)", [ids.owner]);
  await db.exec("UPDATE payout_requests SET status='approved'; UPDATE payout_requests SET status='approved'; UPDATE payout_requests SET status='transferred';");
  const buyer = await db.query<{ subject: string }>("SELECT subject FROM transactional_email_outbox WHERE recipient_id=$1 ORDER BY subject", [ids.buyer]);
  assert.deepEqual(buyer.rows.map((row) => row.subject), ["DP diterima TRP-FIXTURE", "Pembayaran lunas TRP-FIXTURE", "Pengajuan diterima TRP-FIXTURE", "Pengajuan diterima TRP-REJECT", "Pengajuan tidak disetujui TRP-REJECT", "Pesanan disetujui TRP-FIXTURE"].sort());
  const owner = await db.query<{ subject: string }>("SELECT subject FROM transactional_email_outbox WHERE recipient_id=$1 ORDER BY subject", [ids.owner]);
  assert.deepEqual(owner.rows.map((row) => row.subject), ["Dana pencairan telah ditransfer", "Pencairan dana disetujui"]);
  assert.equal((await db.query("SELECT id FROM transactional_email_outbox WHERE recipient_id=$1", [ids.other])).rows.length, 0);

  await db.exec("SET ROLE authenticated");
  assert.equal((await db.query("SELECT id FROM transactional_email_outbox")).rows.length, 13);
  await assert.rejects(db.query("SELECT body FROM transactional_email_outbox"), /permission denied/);
  await db.exec("RESET ROLE");
  await db.query("UPDATE profiles SET account_status='blocked' WHERE id=$1", [ids.admin]);
  await db.exec("SET ROLE authenticated");
  assert.equal((await db.query("SELECT id FROM transactional_email_outbox")).rows.length, 0);
  await assert.rejects(db.query("SELECT save_email_notification_settings(ARRAY['all'])"), /Akses Admin/);
  await db.exec("RESET ROLE");
  await db.query("UPDATE profiles SET account_status='active' WHERE id=$1", [ids.admin]);
  await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [ids.owner]);
  await db.exec("SET ROLE authenticated");
  assert.equal((await db.query("SELECT id FROM transactional_email_outbox")).rows.length, 0);
  await db.exec("RESET ROLE");

  for (const role of ["anon", "authenticated"]) {
    await db.exec("SET ROLE " + role);
    await assert.rejects(db.query("SELECT * FROM transactional_email_outbox"), /permission denied/);
    await assert.rejects(db.query("SELECT * FROM claim_transactional_emails()"), /permission denied/);
    await db.exec("RESET ROLE");
  }
  await db.query("UPDATE auth.users SET email_confirmed_at=NULL WHERE id=$1", [ids.owner]);
  await db.exec("SET ROLE service_role");
  const first = (await db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()")).rows;
  const second = (await db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()")).rows;
  const remaining = [];
  for (let batch = await db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()");
    batch.rows.length; batch = await db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()")) {
    remaining.push(...batch.rows);
  }
  assert.equal(first.length, 3);
  assert.equal(first.length + second.length + remaining.length, 11);
  assert.ok([...first, ...second].every((row) => row.attempts === 1 && row.email !== "owner@example.invalid"));
  assert.equal(new Set([...first, ...second].map((row) => row.id)).size, first.length + second.length);
  assert.equal((await db.query("SELECT * FROM claim_transactional_emails()")).rows.length, 0);
  await db.query("UPDATE transactional_email_outbox SET sent_at=now() WHERE id=$1", [first[0].id]);
  await db.query("UPDATE transactional_email_outbox SET available_at=now(),started_at=now() WHERE id=$1", [first[1].id]);
  await db.query("UPDATE transactional_email_outbox SET available_at=now() WHERE id=$1", [first[2].id]);
  assert.deepEqual((await db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()")).rows.map(({id,attempts}) => ({id,attempts})),
    [{ id: first[2].id, attempts: 2 }]);
  assert.deepEqual((await db.query("SELECT last_error FROM transactional_email_outbox WHERE id=$1", [first[1].id])).rows,
    [{ last_error: "smtp_result_unknown" }]);
  await db.exec("RESET ROLE");

  // A failure after the booking is saved must not roll it back.
  await db.exec("ALTER TABLE transactional_email_outbox ADD CHECK (false) NOT VALID");
  await db.query("INSERT INTO bookings (user_id,booking_code,status) VALUES ($1,'TRP-QUEUE-ERROR','pending_review')", [ids.buyer]);
  assert.equal((await db.query("SELECT id FROM bookings WHERE booking_code='TRP-QUEUE-ERROR'")).rows.length, 1);
});

test("SMTP email has a stable message ID and escaped first-party content", async () => {
  assert.equal(emailSiteOrigin("http://localhost:3000"), null);
  const job = { id: ids.buyer, attempts: 1, email: "buyer@example.invalid", subject: "Pengajuan diterima", body: "<b>Info</b>", target_path: "//external.invalid" };
  const config = { origin: "https://trooper.example.invalid", fromAddress: "booking@example.invalid", fromName: "Trooper" };
  assert.deepEqual(await sendTransactionalEmail(job, config, async (message) => {
    assert.equal(message.messageId, `<trooper-email-${job.id}@trooper.example.invalid>`);
    assert.deepEqual(message.to, { name: "", address: job.email });
    assert.match(String(message.text), /https:\/\/trooper\.example\.invalid\/$/);
    assert.match(String(message.html), /&lt;b&gt;Info&lt;\/b&gt;/);
    return { accepted: [job.email] };
  }), { status: "sent" });
  for (const [error, expected] of [
    [{ responseCode: 421 }, { status: "retry", code: "smtp_421" }],
    [{ responseCode: 550 }, { status: "failed", code: "smtp_550" }],
    [{ code: "ETIMEDOUT", command: "CONN" }, { status: "retry", code: "smtp_connection_interrupted" }],
    [{ code: "ETIMEDOUT", command: "DATA" }, { status: "review", code: "smtp_result_unknown" }],
  ] as const) {
    assert.deepEqual(await sendTransactionalEmail(job, config, async () => { throw error; }), expected);
  }
});
test("email queue endpoint rejects requests without the scheduler secret", async () => {
  const response = await processQueue(new Request("https://trooper.example.invalid/api/cron/transactional-email"));
  assert.equal(response.status, 401);
});

test("authenticated worker falls back to trusted domains when the explicit URL is invalid", async (t) => {
  const config = {
    EMAIL_CRON_SECRET: "a".repeat(32),
    GMAIL_SMTP_USER: "sender@example.invalid",
    GMAIL_SMTP_APP_PASSWORD: "fixture-only-pass",
    VERCEL_ENV: "production",
    VERCEL_PROJECT_PRODUCTION_URL: "trooper.example.invalid",
    NEXT_PUBLIC_SITE_URL: "http://invalid.example.invalid",
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key",
  };
  for (const [key, value] of Object.entries(config)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const fetchMock = t.mock.method(globalThis, "fetch", async (input: string | URL) => {
    assert.equal(String(input), "https://supabase.example.invalid/rest/v1/rpc/claim_transactional_emails");
    return Response.json([]);
  });
  const response = await processQueue(new Request("https://trooper.example.invalid/api/cron/transactional-email", {
    headers: { Authorization: "Bearer " + config.EMAIL_CRON_SECRET },
  }));
  assert.equal(response.status, 200);
  assert.equal((await response.json()).sent, 0);
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  const headers = { Authorization: "Bearer " + config.EMAIL_CRON_SECRET };
  const canonical = await processQueue(new Request("https://sewatroperbwi.vercel.app/api/cron/transactional-email", { headers }));
  assert.equal(canonical.status, 200);
  const untrusted = await processQueue(new Request("https://sewatroperbwi.vercel.app.example.invalid/api/cron/transactional-email", { headers }));
  assert.equal(untrusted.status, 503);
  assert.equal(fetchMock.mock.callCount(), 2);
});

test("Supabase Cron registration references Vault secrets and rejects a readable HTTP queue", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA cron;
    CREATE SCHEMA net;
    CREATE SCHEMA vault;
    CREATE TABLE net.http_request_queue (headers jsonb);
    CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
    CREATE TABLE cron.jobs (name text PRIMARY KEY, schedule text, command text);
    CREATE FUNCTION cron.schedule(job_name text, cadence text, query text) RETURNS bigint LANGUAGE sql AS $$
      INSERT INTO cron.jobs (name,schedule,command) VALUES (job_name,cadence,query)
        ON CONFLICT (name) DO UPDATE SET schedule=EXCLUDED.schedule, command=EXCLUDED.command
      RETURNING 1::bigint;
    $$;
    CREATE FUNCTION net.http_get(url text, headers jsonb, timeout_milliseconds integer) RETURNS bigint LANGUAGE sql AS $$
      INSERT INTO net.http_request_queue (headers) VALUES (headers) RETURNING 1::bigint;
    $$;
    INSERT INTO vault.decrypted_secrets VALUES
      ('trooper_email_worker_url','https://trooper.example.invalid/api/cron/transactional-email'),
      ('trooper_email_cron_secret', repeat('a',32));
    GRANT SELECT (headers) ON net.http_request_queue TO PUBLIC;
  `);
  const scheduleSql = await readFile(new URL("../scripts/schedule-transactional-email.sql", import.meta.url), "utf8");
  await assert.rejects(db.exec(scheduleSql), /Antrean pg_net dapat dibaca/);
  await db.exec("ROLLBACK; REVOKE SELECT (headers) ON net.http_request_queue FROM PUBLIC; GRANT SELECT ON vault.decrypted_secrets TO anon;");
  await assert.rejects(db.exec(scheduleSql), /Vault dapat dibaca/);
  await db.exec("ROLLBACK; REVOKE SELECT ON vault.decrypted_secrets FROM anon;");
  await db.exec(scheduleSql);
  await db.exec(scheduleSql);
  const { rows: [job] } = await db.query<{ schedule: string; command: string }>("SELECT schedule, command FROM cron.jobs");
  assert.equal(job.schedule, "* * * * *");
  assert.doesNotMatch(job.command, /trooper\.example|a{32}/);
  await db.exec(job.command);
  assert.deepEqual((await db.query("SELECT headers->>'Authorization' AS authorization FROM net.http_request_queue")).rows,
    [{ authorization: "Bearer " + "a".repeat(32) }]);
});

test("022 upgrades the deployed 021 in place, with delivery disabled and legacy jobs preserved", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$
      SELECT '00000000-0000-4000-8000-000000000001'::uuid
    $$;
    CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
    CREATE TABLE public.profiles (id uuid PRIMARY KEY, account_status text);
    CREATE TABLE public.user_roles (user_id uuid, role text);
    CREATE FUNCTION public.has_role(p_user uuid, p_role text) RETURNS boolean LANGUAGE sql SECURITY DEFINER AS $$
      SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id=p_user AND role=p_role)
    $$;
    GRANT SELECT ON public.profiles TO authenticated;
    CREATE TABLE public.bookings (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, user_id uuid,
      booking_code text, status text, amount_paid int DEFAULT 0, outstanding int DEFAULT 850000);
    CREATE TABLE public.payment_ledger (booking_id uuid, entry_type text, description text,
      amount int, balance_after int, created_at timestamptz DEFAULT now());
    CREATE TABLE public.payout_requests (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, owner_id uuid, status text);
    CREATE FUNCTION public.apply_midtrans_event(jsonb) RETURNS text LANGUAGE sql AS $$ SELECT 'Midtrans verified'::text $$;
    REVOKE EXECUTE ON FUNCTION public.apply_midtrans_event(jsonb) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.apply_midtrans_event(jsonb) TO service_role;

    CREATE TABLE public.transactional_email_outbox (id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
      event_key text NOT NULL, recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      recipient_role text NOT NULL CHECK (recipient_role IN ('buyer','admin','owner')), subject text NOT NULL,
      body text NOT NULL, target_path text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      available_at timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0,
      sent_at timestamptz, failed_at timestamptz, last_error text, UNIQUE(event_key,recipient_id,recipient_role));
    ALTER TABLE public.transactional_email_outbox ENABLE ROW LEVEL SECURITY;
    GRANT ALL ON public.transactional_email_outbox TO anon, authenticated, service_role;
    CREATE INDEX transactional_email_pending_idx ON public.transactional_email_outbox (available_at)
      WHERE sent_at IS NULL AND failed_at IS NULL;
    CREATE FUNCTION public.enqueue_transactional_email() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
    CREATE TRIGGER bookings_transactional_email AFTER INSERT OR UPDATE OF status, amount_paid
      ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.enqueue_transactional_email();
    CREATE TRIGGER payouts_transactional_email AFTER INSERT OR UPDATE OF status
      ON public.payout_requests FOR EACH ROW EXECUTE FUNCTION public.enqueue_transactional_email();
    CREATE FUNCTION public.claim_transactional_emails()
    RETURNS TABLE (id uuid, attempts integer, email text, subject text, body text, target_path text)
    LANGUAGE sql AS $$ SELECT null::uuid,0,null::text,null::text,null::text,null::text WHERE false $$;

    INSERT INTO auth.users VALUES ('${ids.buyer}','buyer@example.invalid',now());
    INSERT INTO public.profiles VALUES ('${ids.buyer}','active');
    INSERT INTO public.user_roles VALUES ('${ids.buyer}','admin');
    INSERT INTO public.transactional_email_outbox (event_key,recipient_id,recipient_role,subject,body,target_path,sent_at)
    VALUES ('booking:old:paid:10','${ids.buyer}','buyer','Paid','Fixture','/pesanan/old',now()),
           ('booking:old:submitted','${ids.buyer}','buyer','Submitted','Fixture','/pesanan/old',NULL);
  `);
  const upgrade = await readFile(new URL("../supabase/migrations/022_upgrade_transactional_email_gmail.sql", import.meta.url), "utf8");
  const apply = () => db.exec("BEGIN;\n" + upgrade + "\nCOMMIT;");
  await apply();
  assert.deepEqual((await db.query("SELECT enabled FROM email_notification_settings WHERE setting_key='all'")).rows, [{ enabled: false }]);
  assert.deepEqual((await db.query("SELECT subject, setting_key, needs_review_at IS NOT NULL AS review FROM transactional_email_outbox ORDER BY subject")).rows, [
    { subject: "Paid", setting_key: "buyer_payment", review: false },
    { subject: "Submitted", setting_key: "buyer_booking", review: true },
  ]);
  await db.query("INSERT INTO bookings (user_id,booking_code,status) VALUES ($1,'TRP-DISABLED','pending_review')", [ids.buyer]);
  assert.equal((await db.query("SELECT id FROM transactional_email_outbox")).rows.length, 2);
  await db.exec("SET ROLE authenticated");
  await assert.rejects(db.query("SELECT body FROM transactional_email_outbox"), /permission denied/);
  await db.query("SELECT save_email_notification_settings(ARRAY['all','buyer_booking'])");
  await db.exec("RESET ROLE");
  await apply();
  await db.query("INSERT INTO bookings (user_id,booking_code,status) VALUES ($1,'TRP-GMAIL','pending_review')", [ids.buyer]);
  await db.exec("SET ROLE service_role");
  assert.deepEqual((await db.query("SELECT subject FROM claim_transactional_emails()")).rows, [{ subject: "Pengajuan diterima TRP-GMAIL" }]);
});
