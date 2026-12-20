import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import nodemailer, { type SendMailOptions } from "nodemailer";
import { dpBalanceEmailNote, emailSiteOrigin, sendTransactionalEmail, type QueuedEmail } from "../src/lib/services/transactional-email";
import { GET as processQueue } from "../src/app/api/cron/transactional-email/route";

const ids = {
  buyer: "00000000-0000-4000-8000-000000000001",
  admin: "00000000-0000-4000-8000-000000000002",
  owner: "00000000-0000-4000-8000-000000000003",
  other: "00000000-0000-4000-8000-000000000004",
};

test("DP email note states the verified balance and WIB deadline, not a full-payment claim", () => {
  assert.equal(
    dpBalanceEmailNote({ paidAmount: 150000, totalAmount: 500000, deadline: "2026-12-09T01:00:00Z" }),
    "Sisa tagihan setelah DP: Rp 350.000. Tenggat pelunasan: 9 Des 2026, 08.00 WIB. Lihat halaman pesanan untuk status terbaru.",
  );
  assert.equal(dpBalanceEmailNote({ paidAmount: 500000, totalAmount: 500000 }), null);
});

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
    NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION: "true",
    TRANSACTIONAL_EMAIL_PAUSED: "false",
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
  process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION = "false";
  const sandbox = await processQueue(new Request("https://sewatroperbwi.vercel.app/api/cron/transactional-email", { headers }));
  assert.equal((await sandbox.json()).sent, 0);
  process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION = "true";
  process.env.TRANSACTIONAL_EMAIL_PAUSED = "true";
  const paused = await processQueue(new Request("https://sewatroperbwi.vercel.app/api/cron/transactional-email", { headers }));
  assert.deepEqual(await paused.json(), { paused: true });
  assert.equal(fetchMock.mock.callCount(), 3);
});

test("email labels follow the stored payment rather than the current Midtrans mode", async (t) => {
  const config = {
    EMAIL_CRON_SECRET: "a".repeat(32),
    GMAIL_SMTP_USER: "sender@example.invalid",
    GMAIL_SMTP_APP_PASSWORD: "fixture-only-pass",
    NEXT_PUBLIC_SITE_URL: "https://trooper.example.invalid",
    NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION: "true",
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key",
    TRANSACTIONAL_EMAIL_PAUSED: "false",
  };
  for (const [key, value] of Object.entries(config)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
  const jobs = [
    { id: ids.buyer, email: "buyer@example.invalid", subject: "DP diterima" },
    { id: ids.admin, email: "admin@example.invalid", subject: "Pembayaran lunas" },
    { id: ids.owner, email: "owner@example.invalid", subject: "Status pencairan dana" },
  ].map(job => ({ ...job, attempts: 1, body: "Rincian transaksi.", target_path: "/pesanan/test" }));
  const messages: SendMailOptions[] = [];
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async (message: SendMailOptions) => {
      messages.push(message);
      return { accepted: [message.to] };
    },
  }));
  const time = "2026-12-03T02:00:00Z";
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
    const url = new URL(input);
    assert.equal(url.origin, "https://supabase.example.invalid");
    switch (url.pathname) {
      case "/rest/v1/rpc/claim_transactional_emails": return Response.json(jobs);
      case "/rest/v1/rpc/start_transactional_email": return Response.json(time);
      case "/rest/v1/payment_ledger": {
        const booking = url.searchParams.get("booking_id");
        const host = booking === "eq." + ids.buyer ? "app.sandbox.midtrans.com" : "app.midtrans.com";
        return Response.json([{ payment_attempts: { snap_redirect_url: "https://" + host + "/snap/test" } }]);
      }
      case "/rest/v1/bookings": return Response.json({
        total_amount: 500000,
        balance_payment_expires_at: "2026-12-09T01:00:00Z",
        service_date: "2026-12-10",
        start_time: "08:00:00",
        terms_snapshot: { balance_deadline_hours: 24 },
      });
      case "/rest/v1/transactional_email_outbox": {
        if (init.method === "PATCH") {
          assert.equal(url.searchParams.get("started_at"), "eq." + time);
          return Response.json({ id: url.searchParams.get("id")?.slice(3) });
        }
        return Response.json([
          { id: ids.buyer, event_key: "booking:" + ids.buyer + ":paid:150000", setting_key: "buyer_payment" },
          { id: ids.admin, event_key: "booking:" + ids.admin + ":paid:500000", setting_key: "admin_payment" },
        ]);
      }
      default: assert.fail("Unexpected worker HTTP route: " + url.pathname);
    }
  });
  const result = await processQueue(new Request("https://trooper.example.invalid/api/cron/transactional-email", {
    headers: { Authorization: "Bearer " + config.EMAIL_CRON_SECRET },
  }));
  assert.equal(result.status, 200);
  assert.equal((await result.json()).sent, 3);
  const trial = messages.find(email => email.subject === "[Uji coba] DP diterima");
  assert.match(String(trial?.text), /Transaksi uji coba\. Tidak ada dana yang diterima\./);
  assert.match(String(trial?.text), /Sisa tagihan setelah DP: Rp 350\.000\. Tenggat pelunasan: 9 Des 2026, 08\.00 WIB/);
  assert.ok(messages.some(email => email.subject === "Pembayaran lunas"));
  assert.ok(messages.some(email => email.subject === "Status pencairan dana"));
  assert.equal(new Set(messages.map(email => email.messageId)).size, 3);
});

test("payment email is held when its verified ledger entry is missing", async (t) => {
  const config = {
    EMAIL_CRON_SECRET: "a".repeat(32),
    GMAIL_SMTP_USER: "sender@example.invalid",
    GMAIL_SMTP_APP_PASSWORD: "fixture-only-pass",
    NEXT_PUBLIC_SITE_URL: "https://trooper.example.invalid",
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.invalid",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "fixture-service-key",
    TRANSACTIONAL_EMAIL_PAUSED: "false",
  };
  for (const [key, value] of Object.entries(config)) {
    const old = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
  let sendCount = 0;
  t.mock.method(nodemailer, "createTransport", () => ({
    sendMail: async () => { sendCount++; return { accepted: [] }; },
  }));
  t.mock.method(globalThis, "fetch", async (input: string | URL) => {
    const url = new URL(input);
    switch (url.pathname) {
      case "/rest/v1/rpc/claim_transactional_emails": return Response.json([{
        id: ids.buyer, attempts: 1, email: "buyer@example.invalid", subject: "DP diterima",
        body: "Pembayaran diterima.", target_path: "/pesanan/test",
      }]);
      case "/rest/v1/transactional_email_outbox": return Response.json([{
        id: ids.buyer, event_key: "booking:" + ids.buyer + ":paid:150000", setting_key: "buyer_payment",
      }]);
      case "/rest/v1/payment_ledger": return Response.json([]);
      default: assert.fail("Unexpected worker HTTP route: " + url.pathname);
    }
  });
  const response = await processQueue(new Request("https://trooper.example.invalid/api/cron/transactional-email", {
    headers: { Authorization: "Bearer " + config.EMAIL_CRON_SECRET },
  }));
  assert.equal(response.status, 503);
  assert.equal((await response.json()).unrecorded, 1);
  assert.equal(sendCount, 0);
});

test("Supabase Cron uses one HTTPS job with a Vault-only bearer secret", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA cron;
    CREATE SCHEMA vault;
    CREATE SCHEMA extensions;
    CREATE TABLE vault.decrypted_secrets (name text, decrypted_secret text);
    CREATE TABLE cron.job (jobid bigint DEFAULT 1, jobname text PRIMARY KEY, schedule text, command text, active boolean DEFAULT true);
    CREATE TABLE extensions.http_calls (url text, auth_header text, dispatch text);
    CREATE FUNCTION cron.alter_job(id bigint, active boolean) RETURNS void LANGUAGE sql AS $$
      UPDATE cron.job SET active=$2 WHERE jobid=id
    $$;
    CREATE TYPE extensions.http_header AS (field text, value text);
    CREATE FUNCTION extensions.http_header(field text, value text)
    RETURNS extensions.http_header LANGUAGE sql AS $$ SELECT ROW(field, value)::extensions.http_header $$;
    CREATE TYPE extensions.http_request AS (method text, uri text, headers extensions.http_header[], content_type text, content text);
    CREATE FUNCTION cron.schedule(job_name text, cadence text, query text) RETURNS bigint LANGUAGE sql AS $$
      INSERT INTO cron.job (jobname,schedule,command) VALUES (job_name,cadence,query)
        ON CONFLICT (jobname) DO UPDATE SET schedule=EXCLUDED.schedule, command=EXCLUDED.command
      RETURNING 1::bigint;
    $$;
    CREATE FUNCTION extensions.http(request extensions.http_request)
    RETURNS TABLE(status int) LANGUAGE plpgsql AS $$
    BEGIN
      INSERT INTO extensions.http_calls VALUES (request.uri, (request.headers[1]).value, (request.headers[2]).value);
      RETURN QUERY SELECT 202;
    END;
    $$;
    INSERT INTO vault.decrypted_secrets VALUES
      ('trooper_email_worker_url','https://sewatroperbwi.vercel.app/api/cron/transactional-email'),
      ('trooper_email_cron_secret', repeat('a',32));
    GRANT SELECT ON vault.decrypted_secrets TO PUBLIC;
  `);
  const schedule = await readFile(new URL("../scripts/schedule-transactional-email.sql", import.meta.url), "utf8");
  await assert.rejects(db.exec(schedule), /Vault dapat dibaca/);
  await db.exec("ROLLBACK; REVOKE SELECT ON vault.decrypted_secrets FROM PUBLIC;");
  await db.exec("INSERT INTO cron.job (jobname,schedule,command) VALUES ('another-job', '* * * * *', 'SELECT trooper_email_worker_url')");
  await assert.rejects(db.exec(schedule), /sudah dijadwalkan dengan nama lain/);
  await db.exec("ROLLBACK; DELETE FROM cron.job WHERE jobname='another-job';");
  await db.exec(schedule);
  await db.exec(schedule);
  const { rows } = await db.query<{ schedule: string; command: string; active: boolean }>("SELECT schedule, command, active FROM cron.job");
  assert.equal(rows.length, 1);
  assert.equal(rows[0].schedule, "* * * * *");
  assert.equal(rows[0].active, false);
  assert.doesNotMatch(rows[0].command, /a{32}/);
  await db.exec(rows[0].command);
  assert.deepEqual((await db.query("SELECT url,auth_header,dispatch FROM extensions.http_calls")).rows,
    [{ url: "https://sewatroperbwi.vercel.app/api/cron/transactional-email", auth_header: "Bearer " + "a".repeat(32), dispatch: "background" }]);
});

test("022 and 023 upgrade in place with quota, booking order and no legacy replay", async (t) => {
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
      booking_code text, status text, amount_paid int DEFAULT 0, outstanding int DEFAULT 850000,
      service_date date, start_time time, approved_at timestamptz, approval_expires_at timestamptz);
    CREATE TABLE public.payment_attempts (id uuid DEFAULT gen_random_uuid() PRIMARY KEY, booking_id uuid, purpose text, status text, expires_at timestamptz, expected_amount integer);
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

  await db.exec("RESET ROLE");
  const quotaMigration = await readFile(new URL("../supabase/migrations/023_email_dispatch_quota.sql", import.meta.url), "utf8");
  await db.exec(quotaMigration);
  assert.deepEqual((await db.query("SELECT enabled FROM email_notification_settings WHERE setting_key='all'")).rows, [{ enabled: false }]);
  assert.deepEqual((await db.query("SELECT DISTINCT last_error FROM transactional_email_outbox WHERE sent_at IS NULL")).rows, [
    { last_error: "pre_activation_hold" },
  ]);
  await db.query(`INSERT INTO transactional_email_outbox (event_key,recipient_id,recipient_role,setting_key,subject,body,target_path,sent_at)
    SELECT 'fixture:' || n,$1,'buyer','buyer_booking','Fixture delivered','Fixture','/',now()
    FROM generate_series(1,248) AS n`, [ids.buyer]);
  await db.query(`INSERT INTO transactional_email_outbox (event_key,recipient_id,recipient_role,setting_key,subject,body,target_path,created_at)
    SELECT event,$1,'buyer',category,title,'Fixture','/',age
    FROM (VALUES
      ('booking:one:submitted','buyer_booking','Submitted new',now() - interval '26 hours'),
      ('booking:one:approved','buyer_booking','Approved new',now()),
      ('booking:one:paid:95000','buyer_payment','DP new',now()),
      ('booking:one:paid:150000','buyer_payment','Balance new',now()),
      ('payout:one:approved','owner_payout','Payout',now() - interval '2 days')
    ) AS f(event,category,title,age)`, [ids.buyer]);
  await db.exec("SET ROLE authenticated");
  assert.deepEqual((await db.query("SELECT get_email_delivery_quota() AS quota")).rows, [{ quota: { used: 249, limit: 250 } }]);
  await assert.rejects(db.query("SELECT email_delivery_slots_used(now())"), /permission denied/);
  await db.query("SELECT save_email_notification_settings(ARRAY['all','buyer_booking','buyer_payment','owner_payout'])");
  await db.exec("RESET ROLE; SET ROLE service_role");
  assert.deepEqual((await db.query("SELECT subject FROM claim_transactional_emails()")).rows, [{ subject: "Submitted new" }]);
  assert.deepEqual((await db.query("SELECT subject FROM claim_transactional_emails()")).rows, []);
  await db.exec("RESET ROLE; SET ROLE authenticated");
  assert.deepEqual((await db.query("SELECT get_email_delivery_quota() AS quota")).rows, [{ quota: { used: 250, limit: 250 } }]);
  await db.exec("RESET ROLE");
  assert.deepEqual((await db.query("SELECT attempts,failed_at FROM transactional_email_outbox WHERE subject='Payout'")).rows, [{ attempts: 0, failed_at: null }]);

  await db.exec("UPDATE transactional_email_outbox SET sent_at=now()-interval '25 hours' WHERE event_key LIKE 'fixture:%'");
  await db.exec("UPDATE transactional_email_outbox SET started_at=now(),available_at=now()-interval '1 minute' WHERE subject='Submitted new'");
  await db.exec("SET ROLE service_role");
  assert.deepEqual((await db.query("SELECT subject FROM claim_transactional_emails()")).rows, [{ subject: "Payout" }]);
  await db.exec("RESET ROLE");
  assert.deepEqual((await db.query("SELECT last_error FROM transactional_email_outbox WHERE subject='Submitted new'")).rows, [
    { last_error: "smtp_result_unknown" },
  ]);
  await db.exec("UPDATE transactional_email_outbox SET sent_at=now(),needs_review_at=NULL WHERE subject='Submitted new'");
  await db.exec("SET ROLE service_role");
  assert.deepEqual((await db.query("SELECT subject FROM claim_transactional_emails()")).rows, [{ subject: "Approved new" }]);
  await db.exec("RESET ROLE; UPDATE transactional_email_outbox SET sent_at=now() WHERE subject='Approved new'; SET ROLE service_role;");
  assert.deepEqual((await db.query("SELECT subject FROM claim_transactional_emails()")).rows, [{ subject: "DP new" }]);
  await db.exec("RESET ROLE; UPDATE transactional_email_outbox SET sent_at=now() WHERE subject='DP new'; SET ROLE service_role;");
  assert.deepEqual((await db.query("SELECT subject FROM claim_transactional_emails()")).rows, [{ subject: "Balance new" }]);
  await db.exec("RESET ROLE; DELETE FROM user_roles; SET ROLE authenticated");
  await assert.rejects(db.query("SELECT get_email_delivery_quota()"), /Akses Admin/);

  await db.exec("RESET ROLE");
  await t.test("024 schedules actual WIB reminders, expires stale jobs and routes changes only to Buyer and Admin", async () => {
    await db.exec("UPDATE transactional_email_outbox SET failed_at=now() WHERE sent_at IS NULL AND failed_at IS NULL");
    const migration = await readFile(new URL("../supabase/migrations/024_booking_email_lifecycle.sql", import.meta.url), "utf8");
    await db.exec(migration);
    assert.equal((await db.query("SELECT setting_key FROM email_notification_settings WHERE enabled AND setting_key LIKE '%trip%'")).rows.length, 0);
    await db.query("INSERT INTO auth.users VALUES ($1,'active-admin@example.invalid',now()),($2,'owner@example.invalid',now())", [ids.admin, ids.owner]);
    await db.query("INSERT INTO profiles VALUES ($1,'active'),($2,'active')", [ids.admin, ids.owner]);
    await db.query("INSERT INTO user_roles VALUES ($1,'admin'),($2,'owner')", [ids.admin, ids.owner]);
    await db.exec("UPDATE email_notification_settings SET enabled=(setting_key='all' OR setting_key LIKE '%trip_%' OR setting_key='buyer_payment_due')");

    const due = "00000000-0000-4000-8000-000000000010";
    const trip = "00000000-0000-4000-8000-000000000011";
    const rejected = "00000000-0000-4000-8000-000000000012";
    const noInvoice = "00000000-0000-4000-8000-000000000013";
    await db.query(`INSERT INTO bookings (id,user_id,booking_code,status,approval_expires_at,service_date,start_time)
      VALUES ($1,$5,'QA-DUE','approved',now()+interval '2 hours',current_date+5,'08:00'),
        ($2,$5,'QA-TRIP','confirmed',NULL,'2028-05-20','08:00'),
        ($3,$5,'QA-REJECT','pending_review',NULL,current_date+5,'08:00'),
        ($4,$5,'QA-NOINVOICE','approved',now()+interval '2 hours',current_date+5,'08:00')`, [due, trip, rejected, noInvoice, ids.buyer]);
    await db.query("INSERT INTO payment_attempts (booking_id,purpose,status,expires_at) VALUES ($1,'dp','pending',now()+interval '1 hour')", [due]);
    await db.exec("SELECT enqueue_scheduled_booking_email_notices('2028-05-19 00:59:00+00')");
    assert.equal((await db.query("SELECT id FROM transactional_email_outbox WHERE notice_kind='trip_reminder'")).rows.length, 0);
    await db.exec("SELECT enqueue_scheduled_booking_email_notices('2028-05-19 01:00:00+00'); SELECT enqueue_scheduled_booking_email_notices('2028-05-19 02:00:00+00');");
    const tomorrow = await db.query<{recipient_role:string; valid:boolean; stale:boolean}>(`SELECT o.recipient_role,
      booking_email_notice_relevant(o,'2028-05-19 01:15:00+00') AS valid,
      booking_email_notice_relevant(o,'2028-05-19 17:00:00+00') AS stale
      FROM transactional_email_outbox o WHERE notice_kind='trip_reminder' ORDER BY recipient_role`);
    assert.deepEqual(tomorrow.rows, [{recipient_role:"admin",valid:true,stale:false},{recipient_role:"buyer",valid:true,stale:false}]);

    await db.exec("SET ROLE service_role");
    const dueBatch = (await db.query<{id:string;attempts:number;subject:string}>("SELECT id,attempts,subject FROM claim_transactional_emails()")).rows;
    assert.deepEqual(dueBatch.map(x=>x.subject), ["Pengingat tenggat pembayaran QA-DUE"]);
    await db.exec("RESET ROLE");
    const dueEmail = (await db.query<{body:string; instant:Date}>(
      "SELECT body,notice_deadline AS instant FROM transactional_email_outbox WHERE id=$1", [dueBatch[0].id])).rows[0];
    const deadline = (await db.query<{expires_at:Date}>("SELECT expires_at FROM payment_attempts WHERE booking_id=$1", [due])).rows[0];
    assert.deepEqual(dueEmail.instant, deadline.expires_at);
    assert.match(dueEmail.body, /WIB/);
    await db.query("UPDATE payment_attempts SET status='settlement' WHERE booking_id=$1", [due]);
    await db.exec("SET ROLE service_role");
    assert.deepEqual((await db.query("SELECT start_transactional_email($1,$2) AS started", [dueBatch[0].id,dueBatch[0].attempts])).rows,
      [{started:null}]);
    await db.exec("RESET ROLE");
    assert.deepEqual((await db.query("SELECT last_error FROM transactional_email_outbox WHERE id=$1", [dueBatch[0].id])).rows,
      [{last_error:"notice_irrelevant"}]);

    await db.query("UPDATE bookings SET status='payment_received',amount_paid=150000,outstanding=700000 WHERE id=$1", [due]);
    const invoice = (await db.query<{id:string}>(`INSERT INTO payment_attempts (booking_id,purpose,status,expires_at,expected_amount)
      VALUES ($1,'balance','pending','2028-05-19 05:00:00+00',700000) RETURNING id`, [due])).rows[0];
    await db.query(`INSERT INTO payment_attempts (booking_id,purpose,status,expires_at,expected_amount)
      VALUES ($1,'balance','pending',NULL,700000),($1,'balance','pending','2028-05-19 05:00:00+00',1)`, [due]);
    await db.exec("SELECT enqueue_scheduled_booking_email_notices('2028-05-19 01:59:59+00')");
    assert.equal((await db.query("SELECT id FROM transactional_email_outbox WHERE subject LIKE 'Pengingat tenggat pelunasan%'")).rows.length, 0);
    await db.exec("SELECT enqueue_scheduled_booking_email_notices('2028-05-19 02:00:00+00'); SELECT enqueue_scheduled_booking_email_notices('2028-05-19 02:05:00+00');");
    await db.query("UPDATE payment_attempts SET expires_at='2028-05-19 06:00:00+00' WHERE id=$1", [invoice.id]);
    await db.exec("SELECT enqueue_scheduled_booking_email_notices('2028-05-19 03:00:00+00')");
    const balance = (await db.query<{id:string;notice_invoice_id:string;notice_deadline:Date}>(
      "SELECT id,notice_invoice_id,notice_deadline FROM transactional_email_outbox WHERE subject='Pengingat tenggat pelunasan QA-DUE'")).rows;
    assert.equal(balance.length, 1);
    assert.equal(balance[0].notice_invoice_id, invoice.id);
    assert.deepEqual(balance[0].notice_deadline, new Date("2028-05-19T06:00:00Z"));
    await db.query("UPDATE transactional_email_outbox SET sent_at=now() WHERE id=$1", [balance[0].id]);
    await db.query("UPDATE payment_attempts SET expires_at='2028-05-19 07:00:00+00' WHERE id=$1", [invoice.id]);
    await db.exec("SELECT enqueue_scheduled_booking_email_notices('2028-05-19 04:00:00+00')");
    assert.equal((await db.query("SELECT id FROM transactional_email_outbox WHERE subject='Pengingat tenggat pelunasan QA-DUE'")).rows.length, 1);

    await db.query("UPDATE bookings SET service_date=current_date+5,start_time='10:00' WHERE id=$1", [trip]);
    await db.query("UPDATE bookings SET start_time='11:30' WHERE id=$1", [trip]);
    await db.query("UPDATE bookings SET start_time='11:30' WHERE id=$1", [trip]);
    const changes = await db.query<{body:string}>("SELECT body FROM transactional_email_outbox WHERE notice_kind='schedule_changed' AND failed_at IS NULL");
    assert.equal(changes.rows.length, 2);
    assert.ok(changes.rows.every(row=>row.body.includes("11:30 WIB")));
    assert.equal((await db.query("SELECT id FROM transactional_email_outbox WHERE last_error='notice_superseded'")).rows.length, 2);
    await db.query("UPDATE bookings SET status='cancelled_by_admin' WHERE id=$1", [rejected]);
    await db.query("UPDATE bookings SET status='cancelled_by_buyer' WHERE id=$1", [trip]);
    await db.query("UPDATE bookings SET status='cancelled_by_buyer' WHERE id=$1", [trip]);
    await db.query("UPDATE bookings SET status='refund_pending' WHERE id=$1", [trip]);
    await db.exec("SET ROLE service_role");
    const cancelled = (await db.query<{id:string;attempts:number;subject:string}>("SELECT id,attempts,subject FROM claim_transactional_emails()")).rows;
    assert.deepEqual(cancelled.map(x=>x.subject), ["Booking dibatalkan QA-TRIP", "Booking dibatalkan QA-TRIP"]);
    const start = await db.query<{started:Date}>("SELECT start_transactional_email($1,$2) AS started", [cancelled[0].id,cancelled[0].attempts]);
    assert.ok(start.rows[0].started);
    assert.deepEqual((await db.query("SELECT start_transactional_email($1,$2) AS started", [cancelled[0].id,cancelled[0].attempts])).rows,
      [{started:null}]);
    await db.exec("RESET ROLE; SET ROLE authenticated");
    await assert.rejects(db.query("SELECT start_transactional_email(NULL,1)"), /permission denied/);
    await db.exec("RESET ROLE");
    assert.deepEqual((await db.query("SELECT DISTINCT recipient_role FROM transactional_email_outbox WHERE notice_kind='cancelled' ORDER BY recipient_role")).rows, [
      {recipient_role:"admin"}, {recipient_role:"buyer"},
    ]);
  });
});

test("transactional email adapts its status and action to the intended portal", async () => {
  const config = { origin: "https://trooper.example.invalid", fromAddress: "booking@example.invalid", fromName: "Trooper" };
  for (const [subject, target_path, role, action, label] of [
    ["Pesanan disetujui TRP-01", "/pesanan/TRP-01", "Layanan Pelanggan", "Lihat pesanan saya", "Disetujui"],
    ["Pengajuan baru TRP-02", "/admin/pesanan", "Portal Admin", "Kelola pesanan", "Perlu ditinjau"],
    ["Permohonan pencairan baru", "/admin/penarikan", "Portal Admin", "Tinjau pencairan", "Perlu ditinjau"],
    ["Dana pencairan telah ditransfer", "/owner/tarik-dana", "Portal Mitra", "Lihat pencairan dana", "Dana ditransfer"],
    ["[Uji coba] DP diterima TRP-03", "/pesanan/TRP-03", "Layanan Pelanggan", "Lihat pesanan saya", "Transaksi uji coba"],
  ]) {
    const job = { id: ids.buyer, attempts: 1, email: "buyer@example.invalid", subject, target_path, body: "Rincian <aman>.\n\nCatatan tambahan & tenggat." };
    assert.deepEqual(await sendTransactionalEmail(job, config, async (message) => {
      const html = String(message.html);
      assert.ok(html.includes(role));
      assert.ok(html.includes(action));
      assert.ok(html.includes(label));
      assert.ok(html.includes(`href="${config.origin}${target_path}"`));
      assert.match(html, /Rincian &lt;aman&gt;\.<\/p><p/);
      assert.match(html, /Catatan tambahan &amp; tenggat\./);
      assert.ok(String(message.text).includes(job.body));
      assert.equal(message.subject, subject);
      return { accepted: [job.email] };
    }), { status: "sent" });
  }
});
