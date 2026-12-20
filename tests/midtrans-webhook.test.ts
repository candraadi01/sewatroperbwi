import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { POST } from "../src/app/api/webhooks/midtrans/route";
import { sendTransactionalEmail, type QueuedEmail } from "../src/lib/services/transactional-email";

test("Midtrans webhook verifies and applies payment transitions", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  const env = {
    MIDTRANS_SERVER_KEY: "test-midtrans-api-key",
    MIDTRANS_SIGNATURE_SECRET_KEY: "test-midtrans-signature-secret",
    MIDTRANS_MERCHANT_ID: "test-merchant",
    NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION: "false",
    NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.test",
    NEXT_PUBLIC_SUPABASE_ANON_KEY: "test-anon-key",
    SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
  };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }

  await db.exec(`CREATE SCHEMA auth;
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}');
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
    $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT '{}'::jsonb $$;
    GRANT USAGE ON SCHEMA auth,public TO anon,authenticated,service_role;`);
  const migrations = new URL("../supabase/migrations/", import.meta.url);
  for (const file of (await readdir(migrations)).filter((file) => file.endsWith(".sql") && file < "016").sort()) {
    const sql = (await readFile(new URL(file, migrations), "utf8"))
      .replace(/CREATE EXTENSION IF NOT EXISTS "(?:uuid-ossp|pgcrypto)";/g, "")
      .replaceAll("uuid_generate_v4()", "gen_random_uuid()");
    await db.exec(sql);
  }

  const buyer = randomUUID();
  const admin = randomUUID();
  const owner = randomUUID();
  const product = "b1000000-0000-0000-0000-000000000002";
  await db.query("INSERT INTO auth.users(id,email) VALUES($1,'buyer@example.test'),($2,'admin@example.test')", [buyer, admin]);
  await db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [admin]);
  await db.query("INSERT INTO auth.users(id,email) VALUES($1,'owner@example.test')", [owner]);
  await db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'owner')", [owner]);
  await db.query("UPDATE products SET is_sample_data=false,is_owner_approved=true,status='active' WHERE id=$1", [product]);

  async function reserve(choice: "dp" | "full", serviceDate = "2027-01-01") {
    const payload = {
      user_id: buyer, product_id: product, service_date: serviceDate, start_time: "08:00",
      num_units: 1, num_passengers: 1, pickup_zone_id: "", pickup_address: "Test",
      promo_id: "", promo_code: "", base_price: 500000, pickup_cost: 0, subtotal: 500000,
      discount_amount: 0, total_amount: 500000, dp_amount: 150000, dp_percentage: 3000,
      contact_name: "Buyer Test", contact_phone: "081000000000", contact_email: "buyer@example.test",
      payment_choice: choice, notes: "", price_snapshot: {}, product_snapshot: {}, terms_snapshot: {},
      confirmation_hours: 24, idempotency_key: randomUUID(), request_hash: "test",
    };
    await db.exec("SET ROLE service_role");
    try {
    const { rows: [reserved] } = await db.query<{ id: string; code: string }>(
      `SELECT booking->>'id' AS id, booking->>'booking_code' AS code
        FROM (SELECT reserve_booking($1::jsonb)->'booking' AS booking) AS result`,
      [JSON.stringify(payload)],
    );
    return { ...reserved, order: reserved.code + "-1" };
    } finally {
      await db.exec("RESET ROLE");
    }
  }

  async function asAuthenticated<T>(user: string, action: () => Promise<T>) {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]);
    await db.exec("SET ROLE authenticated");
    try {
      return await action();
    } finally {
      await db.exec("RESET ROLE; RESET request.jwt.claim.sub");
    }
  }

  await t.test("isolated staging applies the complete package and enforces effective privileges", async () => {
    // Simulate Supabase's broad legacy table grants without a private Cloud export.
    await db.exec("GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role");
    const pending = await reserve("dp", "2027-01-02");
    const snapshot = async () => (await db.query(`SELECT
      (SELECT jsonb_agg(to_jsonb(b) ORDER BY id) FROM bookings b) AS bookings,
      (SELECT jsonb_agg(to_jsonb(a)-'choice_locked_at' ORDER BY id) FROM payment_attempts a) AS attempts,
      (SELECT jsonb_agg(to_jsonb(l) ORDER BY id) FROM payment_ledger l) AS ledger,
      (SELECT jsonb_agg(to_jsonb(p)-'default_start_time' ORDER BY id) FROM products p) AS products,
      (SELECT jsonb_agg(to_jsonb(r) ORDER BY id) FROM pricing_rules r) AS prices`)).rows;
    const before = await snapshot();
    const atomic = await readFile(new URL("../scripts/apply-supabase-stage2-atomic.sql", import.meta.url), "utf8");
    const parts = await Promise.all([
      "reconcile-migrations-016-020.sql", "harden-supabase-table-grants.sql", "final-supabase-client-grants.sql",
    ].map(file => readFile(new URL(`../scripts/${file}`, import.meta.url), "utf8")));
    const body = (sql: string) => sql.replace(/\r\n/g, "\n").trim()
      .replace(/^BEGIN;$/m, "").replace(/\nCOMMIT;$/, "").replace(/^[ \t]*--.*\n/gm, "").trim();
    assert.equal(body(atomic).replace(/\n{3,}/g, "\n\n"), parts.map(body).join("\n\n").replace(/\n{3,}/g, "\n\n"));
    const catalog = async () => (await db.query(`SELECT
      (SELECT data_type FROM information_schema.columns WHERE table_schema='public'
        AND table_name='products' AND column_name='default_start_time') AS departure_type,
      (SELECT prosrc FROM pg_proc WHERE oid='public.approve_booking(uuid,text,integer)'::regprocedure) AS approve,
      EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND policyname='blackout_admin_and_owner_all') AS legacy_policy,
      has_table_privilege('anon','public.bookings','TRUNCATE') AS truncate_grant,
      has_table_privilege('authenticated','public.bookings','UPDATE') AS update_grant`)).rows;
    const beforeCatalog = await catalog();
    const lateFailure = atomic.replace(/COMMIT;\s*$/, "DO $test$ BEGIN RAISE EXCEPTION 'staging late failure'; END $test$;\nCOMMIT;");
    await assert.rejects(db.exec(lateFailure), /staging late failure/);
    await db.exec("ROLLBACK");
    assert.deepEqual(await catalog(), beforeCatalog);
    assert.deepEqual(await snapshot(), before);
    await db.exec(atomic);
    assert.deepEqual(await snapshot(), before);

    const blocked = randomUUID();
    await db.query("INSERT INTO auth.users(id,email) VALUES($1,'blocked@example.test')", [blocked]);
    await db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [blocked]);
    await db.query("UPDATE profiles SET account_status='blocked' WHERE id=$1", [blocked]);
    const calls = [
      "approve_booking($1)", "reject_booking($1,'test')", "set_booking_status($1,'confirmed')",
      "admin_approve_with_time($1,'',48,'08:00')", "admin_update_trip($1,NULL,'','08:00')",
    ];
    for (const user of [buyer, owner, blocked]) {
      await asAuthenticated(user, async () => {
        for (const call of calls) {
          await assert.rejects(db.query(`SELECT ${call}`, [pending.id]), /admin required/i);
        }
      });
    }
    await asAuthenticated(admin, () => db.query("SELECT admin_approve_with_time($1,'',48,'08:00')", [pending.id]));
    assert.deepEqual((await db.query("SELECT status FROM bookings WHERE id=$1", [pending.id])).rows, [{status:"approved"}]);

  });

  await db.exec("ALTER TABLE auth.users ADD COLUMN email_confirmed_at timestamptz");
  for (const migration of [
    "021_transactional_email.sql",
    "022_upgrade_transactional_email_gmail.sql",
    "023_email_dispatch_quota.sql",
    "024_booking_email_lifecycle.sql",
    "025_unblock_payment_email_when_booking_disabled.sql",
    "026_sandbox_test_email_scope.sql",
  ]) {
    await db.exec(await readFile(new URL(migration, migrations), "utf8"));
  }
  await db.query("UPDATE auth.users SET email_confirmed_at=now() WHERE id IN ($1,$2,$3)", [buyer, admin, owner]);
  await asAuthenticated(admin, () => db.query("SELECT save_email_notification_settings(ARRAY['all','buyer_booking','buyer_payment','admin_booking','admin_payment'])"));

  async function emailEvents(booking: { id: string }, event: string) {
    const { rows } = await db.query<{recipient_role: string; subject: string}>(
      "SELECT recipient_role, subject FROM transactional_email_outbox WHERE event_key LIKE $1 ORDER BY event_key, recipient_role",
      [`booking:${booking.id}:${event}`],
    );
    return rows.map(({ recipient_role, subject }) => [recipient_role, subject]);
  }

  const transactions = new Map<string, Record<string, string>>();
  let rpcCalls = 0;
  let providerCalls = 0;
  t.mock.method(globalThis, "fetch", async (input: string | URL, init: RequestInit) => {
    const url = new URL(input);
    if (url.hostname === "api.sandbox.midtrans.com") {
      const authorization = "Basic " + Buffer.from(env.MIDTRANS_SERVER_KEY + ":").toString("base64");
      assert.equal(new Headers(init.headers).get("authorization"), authorization);
      providerCalls++;
      const order = decodeURIComponent(url.pathname.split("/")[2]);
      return Response.json(transactions.get(order));
    }
    assert.equal(url.href, "https://supabase.example.test/rest/v1/rpc/apply_midtrans_event_with_deadline");
    rpcCalls++;
    const { p } = JSON.parse(String(init.body));
    try {
      await db.exec("SET ROLE service_role");
      const { rows: [schema] } = await db.query<{ has_new_rpc: boolean }>("SELECT to_regprocedure('public.apply_midtrans_event_with_deadline(jsonb)') IS NOT NULL AS has_new_rpc");
      const rpc = schema.has_new_rpc ? "apply_midtrans_event_with_deadline" : "apply_midtrans_event";
      const result = await db.query<{ result: object }>(`SELECT ${rpc}($1::jsonb) AS result`, [JSON.stringify(p)]);
      return Response.json(result.rows[0].result);
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "Amount mismatch") throw error;
      return Response.json({ code: "P0001", message: "Test RPC declined" }, { status: 400 });
    } finally {
      await db.exec("RESET ROLE");
    }
  });

  function publish(order: string, amount: number, status = "settlement", statusCode = "200", fraudStatus = "accept") {
    const data = {
      order_id: order, transaction_id: `txn-${order}`, status_code: statusCode,
      gross_amount: `${amount}.00`, transaction_status: status,
      merchant_id: env.MIDTRANS_MERCHANT_ID, fraud_status: fraudStatus,
    };
    transactions.set(order, data);
    return data;
  }

  function notify(data: ReturnType<typeof publish>, validSignature = true) {
    const signature = createHash("sha512")
      .update(data.order_id + data.status_code + data.gross_amount + env.MIDTRANS_SIGNATURE_SECRET_KEY).digest("hex");
    return POST(new Request("https://app.example.test/api/webhooks/midtrans", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...data, signature_key: validSignature ? signature : "0".repeat(128) }),
    }));
  }

  async function state(booking: { id: string }) {
    const { rows: [row] } = await db.query<{ status: string; amount_paid: number; outstanding: number; credits: number }>(
      `SELECT status, amount_paid, outstanding,
        (SELECT count(*)::int FROM payment_ledger WHERE booking_id=$1 AND entry_type='payment') AS credits
        FROM bookings WHERE id=$1`, [booking.id],
    );
    return row;
  }

  const dp = await reserve("dp");
  const full = await reserve("full");

  await t.test("Admin approves pending bookings without a unit and prepares DP or full invoices with the same WIB deadline", async () => {
    await db.exec("SET TIME ZONE 'America/New_York'");
    for (const [booking, choice, amount, hours] of [
      [dp, "dp", 150000, 48],
      [full, "full", 500000, 3],
    ] as const) {
      assert.deepEqual(await state(booking), { status: "pending_review", amount_paid: 0, outstanding: 500000, credits: 0 });
      assert.equal((await db.query("SELECT id FROM payment_attempts WHERE booking_id=$1", [booking.id])).rows.length, 0);
      for (const user of [owner, buyer]) {
        await asAuthenticated(user, async () => {
          await assert.rejects(db.query("SELECT approve_booking($1)", [booking.id]), /Active admin required/);
          await assert.rejects(db.query("SELECT admin_approve_with_time($1,'Test',48,NULL)", [booking.id]), /Active admin required/);
          await assert.rejects(db.query("SELECT reject_booking($1,'Test')", [booking.id]), /Active admin required/);
        });
      }
      await asAuthenticated(admin, async () => {
        if (choice === "dp") await db.query("SELECT approve_booking($1)", [booking.id]);
        else await db.query("SELECT admin_approve_with_time($1,'Test',$2,NULL)", [booking.id, hours]);
        await assert.rejects(db.query("SELECT approve_booking($1)", [booking.id]), /not awaiting review/);
      });

      const { rows: [invoice] } = await db.query(
        `SELECT b.status::text, b.approved_by, a.purpose::text, a.expected_amount, a.midtrans_order_id,
                a.status::text AS invoice_status, a.expires_at=b.approval_expires_at AS deadlines_match,
                (extract(epoch FROM b.approval_expires_at-b.approved_at)/3600)::int AS hours,
                EXISTS (SELECT 1 FROM booking_status_history h WHERE h.booking_id=b.id
                        AND h.old_status='pending_review' AND h.new_status='approved' AND h.changed_by=b.approved_by) AS history_recorded,
                EXISTS (SELECT 1 FROM notification_outbox n WHERE n.recipient_id=b.user_id
                        AND n.body='Booking '||b.booking_code||' disetujui. Silakan bayar sebelum '||
                        to_char((b.approval_expires_at AT TIME ZONE 'UTC') + interval '7 hours','DD/MM/YYYY HH24:MI')||' WIB.') AS wib_notice
          FROM bookings b JOIN payment_attempts a ON a.booking_id=b.id WHERE b.id=$1`, [booking.id],
      );
      assert.deepEqual(invoice, {
        status: "approved", approved_by: admin, purpose: choice, expected_amount: amount,
        midtrans_order_id: booking.order, invoice_status: "pending", deadlines_match: true,
        hours, history_recorded: true, wib_notice: true,
      });

      await db.exec("SET ROLE service_role");
      try {
        const { rows } = await db.query(
          `SELECT attempt->>'midtrans_order_id' AS order_id, (attempt->>'expected_amount')::int AS amount
            FROM (SELECT prepare_initial_payment($1,$2,$3)->'attempt' AS attempt) AS result`,
          [booking.id, buyer, choice],
        );
        assert.deepEqual(rows, [{ order_id: booking.order, amount }]);
      } finally {
        await db.exec("RESET ROLE");
      }
    }

    const rejected = await reserve("dp");
    await asAuthenticated(admin, () => db.query("SELECT reject_booking($1,'Armada tidak tersedia')", [rejected.id]));
    const { rows } = await db.query("SELECT status, rejection_reason FROM bookings WHERE id=$1", [rejected.id]);
    assert.deepEqual(rows, [{ status: "cancelled_by_admin", rejection_reason: "Armada tidak tersedia" }]);
    assert.deepEqual(await emailEvents(dp, "submitted"), [
      ["admin", "Pengajuan baru " + dp.code], ["buyer", "Pengajuan diterima " + dp.code],
    ]);
    assert.deepEqual(await emailEvents(dp, "approved"), [["buyer", "Pesanan disetujui " + dp.code]]);
    assert.deepEqual(await emailEvents(rejected, "rejected"), [["buyer", "Pengajuan tidak disetujui " + rejected.code]]);
  });

  await t.test("invalid signature, mismatched identifiers or amounts and unaccepted provider status cannot credit", async () => {
    const payment = publish(dp.order, 150000);
    assert.equal((await notify(payment, false)).status, 403);
    assert.equal(providerCalls, 0);
    assert.equal((await notify({ ...payment, transaction_id: "different" })).status, 403);
    assert.equal((await notify({ ...payment, gross_amount: "149999.99" })).status, 403);
    assert.equal(rpcCalls, 0);
    assert.equal((await notify(publish(dp.order, 150001))).status, 503);
    assert.equal((await notify(publish(dp.order, 150000, "settlement", "201"))).status, 200);
    assert.equal((await notify(publish(dp.order, 150000, "capture", "200", "challenge"))).status, 200);
    publish(dp.order, 150000, "pending", "201");
    assert.equal((await notify(payment)).status, 200);
    assert.deepEqual(await state(dp), { status: "approved", amount_paid: 0, outstanding: 500000, credits: 0 });
    assert.deepEqual(await emailEvents(dp, "paid:%"), []);
  });

  await t.test("approved DP is partial and capture, settlement and retries credit once", async () => {
    const capture = publish(dp.order, 150000, "capture");
    assert.equal((await notify(capture)).status, 200);
    const settlement = publish(dp.order, 150000);
    assert.equal((await notify(settlement)).status, 200);
    const duplicate = await notify(settlement);
    assert.equal(duplicate.status, 200);
    assert.deepEqual((await duplicate.json()).result, { duplicate: true });
    assert.equal((await notify(publish(dp.order, 150000, "cancel", "202"))).status, 200);
    assert.deepEqual(await state(dp), { status: "payment_received", amount_paid: 150000, outstanding: 350000, credits: 1 });
    const { rows: [attempt] } = await db.query<{ status: string }>("SELECT status FROM payment_attempts WHERE midtrans_order_id=$1", [dp.order]);
    assert.equal(attempt.status, "settlement");
    assert.deepEqual(await emailEvents(dp, "paid:%"), [
      ["admin", "DP diterima " + dp.code], ["buyer", "DP diterima " + dp.code],
    ]);
  });

  await t.test("approved full payment clears outstanding and keeps vehicle confirmation separate", async () => {
    const settlement = publish(full.order, 500000);
    assert.equal((await notify(settlement)).status, 200);
    assert.deepEqual(await state(full), { status: "payment_received", amount_paid: 500000, outstanding: 0, credits: 1 });
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [admin]);
    try {
      await db.query("SELECT set_booking_status($1,'confirmed','Test')", [full.id]);
    } finally {
      await db.exec("RESET request.jwt.claim.sub");
    }
    assert.equal((await notify(settlement)).status, 200);
    assert.deepEqual(await state(full), { status: "confirmed", amount_paid: 500000, outstanding: 0, credits: 1 });
    assert.deepEqual(await emailEvents(full, "paid:%"), [
      ["admin", "Pembayaran lunas " + full.code], ["buyer", "Pembayaran lunas " + full.code],
    ]);
  });

  await t.test("failed balance attempts preserve DP and a verified balance completes payment", async () => {
    for (const status of ["failure", "expire", "cancel", "settlement"]) {
      const { rows: [row] } = await db.query<{ order_id: string }>(
        "SELECT prepare_balance_payment($1,$2,$3)->'attempt'->>'midtrans_order_id' AS order_id",
        [dp.id, buyer, randomUUID()],
      );
      assert.equal((await notify(publish(row.order_id, 350000, status))).status, 200);
      if (status !== "settlement") {
        assert.equal((await notify(publish(row.order_id, 350000, "pending", "201"))).status, 200);
        const { rows: [attempt] } = await db.query<{ status: string }>("SELECT status FROM payment_attempts WHERE midtrans_order_id=$1", [row.order_id]);
        assert.equal(attempt.status, status);
        assert.deepEqual(await state(dp), { status: "payment_received", amount_paid: 150000, outstanding: 350000, credits: 1 });
      }
    }
    assert.deepEqual(await state(dp), { status: "payment_received", amount_paid: 500000, outstanding: 0, credits: 2 });
    assert.deepEqual(await emailEvents(dp, "paid:500000"), [
      ["admin", "Pembayaran lunas " + dp.code], ["buyer", "Pembayaran lunas " + dp.code],
    ]);
  });
  await t.test("verified DP, full and balance reach only Buyer and Admin without duplicate sends", async () => {
    await db.exec("BEGIN; SET LOCAL ROLE service_role");
    try {
      const delivered: { email: string; subject: string; messageId: string }[] = [];
      for (let batch = 0; batch < 10; batch++) {
        const { rows } = await db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()");
        if (rows.length === 0) break;
        for (const job of rows) {
          const startJob = () => db.query<{ started_at: Date | null }>(
            "SELECT start_transactional_email($1,$2) AS started_at", [job.id, job.attempts],
          );
          const { rows: [{ started_at }] } = await startJob();
          assert.ok(started_at);
          assert.deepEqual((await startJob()).rows, [{ started_at: null }]);
          const result = await sendTransactionalEmail(job, {
            fromName: "Trooper QA", fromAddress: "sender@example.test", origin: "https://trooper.example.test",
          }, async (message) => {
            assert.deepEqual(message.to, { name: "", address: job.email });
            assert.equal(message.subject, job.subject);
            assert.equal(message.messageId, '<trooper-email-' + job.id + '@trooper.example.test>');
            delivered.push({ email: job.email, subject: job.subject, messageId: String(message.messageId) });
            return { accepted: [job.email] };
          });
          assert.equal(result.status, "sent");
          const recorded = await db.query(
            "UPDATE transactional_email_outbox SET sent_at=clock_timestamp() WHERE id=$1 AND attempts=$2 AND started_at=$3 AND sent_at IS NULL RETURNING id",
            [job.id, job.attempts, started_at.toISOString()],
          );
          assert.deepEqual(recorded.rows, [{ id: job.id }]);
        }
      }
      assert.deepEqual((await db.query("SELECT id FROM claim_transactional_emails()")).rows, []);
      assert.equal(new Set(delivered.map(item => item.messageId)).size, delivered.length);
      for (const email of ["buyer@example.test", "admin@example.test"]) {
        const subjects = delivered.filter(item => item.email === email).map(item => item.subject);
        assert.deepEqual(subjects.filter(subject => subject.endsWith(dp.code) && /^(DP diterima|Pembayaran lunas)/.test(subject)), [
          "DP diterima " + dp.code, "Pembayaran lunas " + dp.code,
        ]);
        assert.equal(subjects.filter(subject => subject === "Pembayaran lunas " + full.code).length, 1);
      }
      assert.equal(delivered.filter(item => /^(DP diterima|Pembayaran lunas)/.test(item.subject)).length, 6);
    } finally {
      await db.exec("ROLLBACK");
    }
  });
  await t.test("Sandbox claims only recent jobs for an allowlisted booking and recipients", async () => {
    await db.exec("BEGIN");
    try {
      const outside = randomUUID();
      await db.query("INSERT INTO auth.users(id,email,email_confirmed_at) VALUES($1,'outside@example.test',now())", [outside]);
      await db.query("UPDATE bookings SET user_id=$1 WHERE id<>$2", [outside, dp.id]);
      await db.query(
        "UPDATE transactional_email_outbox SET created_at=now()-interval '1 day' WHERE recipient_id=$1 AND event_key=$2",
        [buyer, "booking:" + dp.id + ":submitted"],
      );
      await db.query(
        "UPDATE transactional_email_outbox SET attempts=6,available_at=now()-interval '1 minute' WHERE event_key LIKE $1",
        ["booking:" + full.id + ":%"],
      );
      const otherJobs = async () => (await db.query(
        "SELECT id,attempts,claimed_at,failed_at,needs_review_at FROM transactional_email_outbox WHERE event_key LIKE $1 OR created_at<now()-interval '1 hour' ORDER BY id",
        ["booking:" + full.id + ":%"],
      )).rows;
      const before = await otherJobs();
      assert.ok(before.length > 1);
      const query = "SELECT * FROM claim_demo_transactional_emails($1,now()-interval '10 minutes')";
      const emails = ["buyer@example.test", "admin@example.test"];
      await db.exec("SET LOCAL ROLE authenticated; SAVEPOINT claim_acl");
      await assert.rejects(db.query(query, [emails]), /permission denied/);
      await db.exec("ROLLBACK TO claim_acl; RESET ROLE; SET LOCAL ROLE service_role");
      assert.deepEqual((await db.query(query, [null])).rows, []);
      const run = (allowed: string[] = emails) => db.query<QueuedEmail>(query, [allowed]);
      const first = await run();
      assert.deepEqual(first.rows.map(job => job.subject).sort(), [
        "Pengajuan baru " + dp.code, "Pesanan disetujui " + dp.code,
      ]);
      assert.deepEqual((await run()).rows, []);
      for (const job of first.rows) {
        await db.query("SELECT start_transactional_email($1,$2)", [job.id, job.attempts]);
        await db.query("UPDATE transactional_email_outbox SET sent_at=now() WHERE id=$1", [job.id]);
      }
      const buyerOnly = await run(["buyer@example.test"]);
      assert.deepEqual(buyerOnly.rows.map(job => [job.subject, job.email]), [
        ["DP diterima " + dp.code, "buyer@example.test"],
      ]);
      const adminJob = await run();
      assert.deepEqual(adminJob.rows.map(job => [job.subject, job.email]), [
        ["DP diterima " + dp.code, "admin@example.test"],
      ]);
      assert.deepEqual(await otherJobs(), before);
    } finally {
      await db.exec("ROLLBACK");
    }
  });

  await t.test("paused booking email does not block Buyer or Admin payment and held jobs remain pending", async () => {
    await db.exec("BEGIN");
    try {
      await asAuthenticated(admin, () => db.query(
        "SELECT save_email_notification_settings(ARRAY['all','buyer_payment','admin_payment'])",
      ));
      const select = () => db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()");
      const { rows } = await select();
      const dpMail = rows.filter(job => job.subject === "DP diterima " + dp.code);
      assert.deepEqual(dpMail.map(job => job.email).sort(), ["admin@example.test", "buyer@example.test"]);
      assert.equal(rows.some(job => job.subject === "Pembayaran lunas " + dp.code), false);
      assert.ok((await select()).rows.every(job => !rows.some(leased => leased.id === job.id)));

      const { rows: held } = await db.query(
        "SELECT attempts, failed_at, sent_at FROM transactional_email_outbox WHERE recipient_id=$1 AND event_key=$2",
        [buyer, "booking:" + dp.id + ":submitted"],
      );
      assert.deepEqual(held, [{ attempts: 0, failed_at: null, sent_at: null }]);
    } finally {
      await db.exec("ROLLBACK");
    }
  });

  await t.test("an in-flight booking email remains a predecessor when Admin disables its category", async () => {
    await db.exec("BEGIN");
    try {
      const { rows: [inFlight] } = await db.query<{id: string}>(
        "SELECT id FROM transactional_email_outbox WHERE recipient_id=$1 AND event_key=$2",
        [buyer, "booking:" + dp.id + ":submitted"],
      );
      await db.query(
        "UPDATE transactional_email_outbox SET started_at=now(), available_at=now()+interval '5 minutes' WHERE id=$1",
        [inFlight.id],
      );
      await asAuthenticated(admin, () => db.query("SELECT save_email_notification_settings(ARRAY['all','buyer_payment'])"));
      const select = () => db.query<QueuedEmail>("SELECT * FROM claim_transactional_emails()");
      assert.ok((await select()).rows.every(job => !job.subject.endsWith(dp.code)));
      await db.query("UPDATE transactional_email_outbox SET sent_at=now() WHERE id=$1", [inFlight.id]);
      assert.ok((await select()).rows.some(job => job.subject === "DP diterima " + dp.code));
    } finally {
      await db.exec("ROLLBACK");
    }
  });
  await t.test("active Admin can configure payout mail, while the Owner receives only their payout outcomes", async () => {
    const blocked = (await db.query<{id: string}>("SELECT id FROM auth.users WHERE email='blocked@example.test'")).rows[0].id;
    for (const user of [buyer, owner, blocked]) {
      await asAuthenticated(user, async () => {
        await assert.rejects(db.query("SELECT save_email_notification_settings(ARRAY['all'])"), /Akses Admin/);
        await assert.rejects(db.query("SELECT get_email_delivery_quota()"), /Akses Admin/);
      });
    }
    await asAuthenticated(admin, async () => {
      await db.query("SELECT save_email_notification_settings(ARRAY['all','admin_payout','owner_payout'])");
      assert.deepEqual((await db.query("SELECT get_email_delivery_quota() AS quota")).rows, [{ quota: { used: 0, limit: 250 } }]);
    });

    const submit = async () => (await asAuthenticated(owner, () => db.query<{id: string}>(
      "INSERT INTO payout_requests(owner_id,amount,bank_name,account_number,account_holder) VALUES($1,100000,'Test','1234','Test Owner') RETURNING id",
      [owner],
    ))).rows[0].id;
    const approved = await submit();
    const rejected = await submit();
    const change = (id: string, status: string) =>
      db.query("UPDATE payout_requests SET status=$2 WHERE id=$1 RETURNING id", [id, status]);
    assert.deepEqual((await asAuthenticated(owner, () => change(approved, "approved"))).rows, []);
    await asAuthenticated(admin, async () => {
      for (const status of ["approved", "approved", "transferred"]) {
        assert.deepEqual((await change(approved, status)).rows, [{ id: approved }]);
      }
      assert.deepEqual((await change(rejected, "rejected")).rows, [{ id: rejected }]);
    });
    const emails = await db.query(
      "SELECT event_key,recipient_id,recipient_role FROM transactional_email_outbox WHERE event_key LIKE 'payout:%'",
    );
    assert.deepEqual(emails.rows.map(row => JSON.stringify(row)).sort(), [
      { event_key: 'payout:' + approved + ':pending', recipient_id: admin, recipient_role: "admin" },
      { event_key: 'payout:' + approved + ':approved', recipient_id: owner, recipient_role: "owner" },
      { event_key: 'payout:' + approved + ':transferred', recipient_id: owner, recipient_role: "owner" },
      { event_key: 'payout:' + rejected + ':pending', recipient_id: admin, recipient_role: "admin" },
      { event_key: 'payout:' + rejected + ':rejected', recipient_id: owner, recipient_role: "owner" },
    ].map(row => JSON.stringify(row)).sort());

    await asAuthenticated(admin, () => db.query("SELECT save_email_notification_settings(ARRAY['all','admin_payout'])"));
    const claimed = await db.query("SELECT email FROM claim_transactional_emails()");
    assert.deepEqual(claimed.rows, [{ email: "admin@example.test" }, { email: "admin@example.test" }]);
    assert.deepEqual((await db.query("SELECT email FROM claim_transactional_emails()")).rows, []);
    await asAuthenticated(admin, () => db.query("SELECT save_email_notification_settings(ARRAY['all','owner_payout'])"));
    assert.deepEqual((await db.query("SELECT email FROM claim_transactional_emails()")).rows, [
      { email: "owner@example.test" }, { email: "owner@example.test" }, { email: "owner@example.test" },
    ]);
  });
  await t.test("fleet review, allocation, calendar and Sandbox payout stay scoped and transactional", async (fleetTest) => {
    await db.exec("BEGIN");
    try {
      for (const file of ["027_fleet_publication_and_calendar.sql", "028_fleet_booking_allocation.sql", "029_fleet_earnings_and_payouts.sql", "030_booking_cancellation_and_sandbox_refunds.sql", "031_direct_fleet_booking.sql", "032_payment_deadlines_and_late_reconciliation.sql", "033_package_fleet_availability.sql"]) {
        await db.exec(await readFile(new URL(file, migrations), "utf8"));
      }
      await db.exec(await readFile(new URL("039_owner_fleet_color_selection.sql", migrations), "utf8"));
      await db.exec(await readFile(new URL("044_fleet_package_details.sql", migrations), "utf8"));
      await db.exec(await readFile(new URL("045_fleet_submission_controls.sql", migrations), "utf8"));
      await db.exec(await readFile(new URL("046_owner_catalog_management.sql", migrations), "utf8"));
      await db.exec(await readFile(new URL("047_owner_pickup_areas.sql", migrations), "utf8"));
      await db.exec(await readFile(new URL("048_initial_fleet_schedule.sql", migrations), "utf8"));
      async function asFleetActor<T>(actor: string, run: () => Promise<T>) {
        await db.exec("SAVEPOINT fleet_actor");
        await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [actor]);
        await db.exec("SET LOCAL ROLE authenticated");
        try {
          const result = await run();
          await db.exec("RESET ROLE; RESET request.jwt.claim.sub; RELEASE SAVEPOINT fleet_actor");
          return result;
        } catch (error) {
          await db.exec("ROLLBACK TO fleet_actor; RELEASE SAVEPOINT fleet_actor");
          throw error;
        }
      }
      const draft = JSON.stringify({
        name: "Trooper Uji", model: "Isuzu 4x4", seats: 6, photo: "/images/trooper-reference.jpg",
        description: "Armada pengujian berkualitas untuk perjalanan wisata", facilities: "AC",
        owner_base_price: 350000, rental_hours: 12, driver_included: true,
        service_kind: "paket_rute", route_name: "Baluran", short_description: "Paket wisata Baluran",
        excluded_facilities: "Tiket masuk", departure_times: "08:00, 13:00", min_booking_hours: 24,
        gallery: "/images/trooper-reference.jpg",
      });
      const { rows: [{ id }] } = await asFleetActor(owner, () => db.query<{id:string}>(
        "SELECT save_fleet_submission_with_days(NULL,$1::jsonb,'submit',0,'',ARRAY['hijau'],NULL,NULL,'maintenance','Servis',ARRAY['2027-12-10'::date,'2027-12-12'::date]) AS id", [draft],
      ));
      assert.deepEqual((await asFleetActor(buyer, () => db.query("SELECT id FROM fleet_vehicles"))).rows, []);
      assert.deepEqual((await db.query("SELECT value->'available' AS colors FROM site_settings WHERE key=$1", ["fleet_colors:armada:"+id])).rows,[{colors:["hijau"]}]);
      assert.deepEqual((await db.query("SELECT service_date::text AS date FROM fleet_calendar_days WHERE vehicle_id=$1 ORDER BY service_date",[id])).rows,[{date:"2027-12-10"},{date:"2027-12-12"}]);
      const catalog = () => db.query("SELECT id,sale_price FROM public_fleet_catalog(NULL,6)");
      assert.deepEqual((await catalog()).rows, []);
      const review = (price: number) => db.query("SELECT admin_review_fleet_vehicle($1,$2::jsonb,'approve',$3,'')", [id,draft,price]);
      const rejectsAs = async (actor: string, query: () => Promise<unknown>, expected: RegExp) => {
        await db.exec("SAVEPOINT denied");
        await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [actor]);
        await db.exec("SET LOCAL ROLE authenticated");
        try { await assert.rejects(query(), expected); }
        finally { await db.exec("ROLLBACK TO denied; RESET ROLE; RESET request.jwt.claim.sub; RELEASE SAVEPOINT denied"); }
      };
      await fleetTest.test("notification read and dismiss state is scoped to the signed-in account", async () => {
        await db.exec(await readFile(new URL("043_portal_notification_state.sql", migrations), "utf8"));
        const save = (userId: string, action: string) => db.query(
          "INSERT INTO portal_notification_state(user_id,event_id,action) VALUES ($1,'request-test',$2) ON CONFLICT DO NOTHING",
          [userId, action],
        );
        await asFleetActor(buyer, async () => {
          await save(buyer, "read");
          await save(buyer, "read");
          await save(buyer, "dismiss");
        });
        const list = () => db.query("SELECT action FROM portal_notification_state ORDER BY action");
        assert.deepEqual((await asFleetActor(buyer, list)).rows, [{ action: "dismiss" }, { action: "read" }]);
        assert.deepEqual((await asFleetActor(owner, list)).rows, []);
        await rejectsAs(owner, () => save(buyer, "dismiss"), /row-level security/);
      });
      await rejectsAs(owner, () => review(425000), /Admin required/);
      await rejectsAs(admin, () => review(349999), /below owner agreement/);
      await asFleetActor(admin, () => review(425000));
      const publishedDetails = (await db.query("SELECT service_type,route_name,default_start_time,excluded_facilities,gallery_images FROM products WHERE fleet_vehicle_id=$1", [id])).rows[0];
      assert.deepEqual(publishedDetails, {service_type:"paket_rute",route_name:"Baluran",default_start_time:"08:00, 13:00",excluded_facilities:["Tiket masuk"],gallery_images:["/images/trooper-reference.jpg"]});
      assert.deepEqual((await catalog()).rows, [{ id, sale_price: 425000 }]);

      await fleetTest.test("published owner edits preserve prices, price requests require approval, and custom colors stay scoped", async () => {
        const edit = (payload: string) => db.query("SELECT save_fleet_submission($1,$2::jsonb,'owner_edit',0,'',NULL,NULL,NULL,'available','')",[id,payload]);
        const changed = JSON.stringify({...JSON.parse(draft),name:"Trooper Uji Edit"});
        await rejectsAs(buyer, () => edit(changed), /Owner required/);
        await rejectsAs(owner, () => edit(JSON.stringify({...JSON.parse(changed),owner_base_price:1})), /Agreed price is locked/);
        await asFleetActor(owner, () => edit(changed));
        const active = async () => (await db.query("SELECT publication_status,published->>'name' AS name,published->>'owner_base_price' AS base,published->>'sale_price' AS sale,draft->>'owner_base_price' AS requested FROM fleet_vehicles WHERE id=$1",[id])).rows;
        assert.deepEqual(await active(),[{publication_status:"published",name:"Trooper Uji Edit",base:"350000",sale:"425000",requested:"350000"}]);
        await asFleetActor(owner, () => db.query("SELECT owner_request_fleet_price($1,360000)",[id]));
        await asFleetActor(owner, () => edit(draft));
        assert.deepEqual(await active(),[{publication_status:"pending",name:"Trooper Uji",base:"350000",sale:"425000",requested:"360000"}]);
        await asFleetActor(admin, () => db.query("SELECT admin_review_fleet_vehicle($1,'{}','reject',0,'Uji')",[id]));
        await asFleetActor(owner, () => edit(draft));
        await asFleetActor(owner, () => db.query("SELECT owner_add_fleet_color($1,ARRAY['hijau'],'Biru tua','#123456')",[id]));
        assert.deepEqual((await db.query("SELECT value->'available' AS colors FROM site_settings WHERE key=$1",["fleet_colors:armada:"+id])).rows,[{colors:["hijau","Biru tua"]}]);
      });

      const slot = (kind: string) => db.query("SELECT set_fleet_calendar_days($1,'2027-01-01','2027-01-01',$2,'Uji')", [id,kind]);
      await asFleetActor(owner, () => slot("maintenance"));
      assert.deepEqual((await db.query("SELECT id FROM public_fleet_catalog('2027-01-01',6)")).rows, []);
      await asFleetActor(owner, () => slot("available"));
      const assign = (booking: string) => db.query("SELECT admin_assign_fleet($1,$2::uuid[])", [booking,[id]]);
      await asFleetActor(admin, () => assign(dp.id));
      await rejectsAs(admin, () => assign(full.id), /duplicate key|unique constraint/);
      await rejectsAs(owner, () => slot("offline"), /already reserved/);
      await asFleetActor(admin, () => db.query("SELECT admin_reschedule_fleet_booking($1,'2027-01-04','08:00','Uji pindah')",[dp.id]));
      assert.deepEqual((await db.query("SELECT id FROM public_fleet_catalog('2027-01-04',1)")).rows, []);
      assert.deepEqual((await db.query("SELECT id FROM public_fleet_catalog('2027-01-01',1)")).rows, []);

      await db.query("UPDATE payment_attempts SET snap_redirect_url='https://app.sandbox.midtrans.com/snap/test' WHERE booking_id=$1 AND status IN ('captured','settlement')",[dp.id]);
      const balance = (mode:string) => asFleetActor(owner, () => db.query<{amount:number}>(
        "SELECT (get_my_fleet_balance($1)->>'available')::integer AS amount",[mode]
      ));
      assert.deepEqual((await balance("sandbox")).rows,[{amount:0}]);
      await db.query("UPDATE bookings SET status='completed' WHERE id=$1",[dp.id]);
      assert.deepEqual((await balance("sandbox")).rows,[{amount:350000}]);
      assert.deepEqual((await balance("production")).rows,[{amount:0}]);
      await db.exec("SET LOCAL ROLE service_role");
      const key = randomUUID();
      const request = (requestKey:string, amount:number) => db.query<{id:string}>(
        "SELECT (request_owner_fleet_payout($1,'sandbox',$2,$3,'Bank Uji','1234','Owner Uji')).id",[owner,requestKey,amount],
      );
      const payout = (await request(key,250000)).rows[0];
      assert.deepEqual((await request(key,250000)).rows,[payout]);
      await db.exec("SAVEPOINT overdraw");
      await assert.rejects(request(randomUUID(),150000),/Insufficient balance/);
      await db.exec("ROLLBACK TO overdraw; RELEASE SAVEPOINT overdraw");
      const step = (action:string) => db.query("SELECT admin_transition_fleet_payout($1,$2,'sandbox',$3,'','')", [admin,payout.id,action]);
      await db.exec("SAVEPOINT payout_transition");
      await assert.rejects(step("transfer"),/Invalid payout transition/);
      await db.exec("ROLLBACK TO payout_transition; RELEASE SAVEPOINT payout_transition");
      await step("approve");
      await step("transfer");
      await db.exec("RESET ROLE");
      assert.deepEqual((await balance("sandbox")).rows,[{amount:100000}]);
      const beforeCancel = await asFleetActor(buyer, () => db.query("SELECT request_booking_cancellation($1,'Perlu batalkan perjalanan')", [full.id]));
      assert.equal(beforeCancel.rows.length, 1);
      await asFleetActor(admin, () => db.query("SELECT review_booking_cancellation($1,true,'Diperiksa')", [full.id]));
      const refundedState = await state(full);
      assert.equal(refundedState.status, "refund_pending");
      const { rows: [paidFull] } = await db.query<{id:string}>("UPDATE payment_attempts SET snap_redirect_url='https://app.sandbox.midtrans.com/snap/test' WHERE booking_id=$1 AND status IN ('captured','settlement') RETURNING id",[full.id]);
      const refund = (key: string) => asFleetActor(admin, () => db.query(
        "SELECT record_sandbox_booking_refund($1,100000,'Nominal diperiksa', $2,true) AS id",[paidFull.id,key],
      ));
      const refundKey = randomUUID();
      const recorded = await refund(refundKey);
      assert.deepEqual((await refund(refundKey)).rows, recorded.rows);
      assert.equal((await state(full)).status, "refunded");
      assert.deepEqual((await db.query("SELECT amount,description FROM payment_ledger WHERE booking_id=$1 AND entry_type='refund'",[full.id])).rows,
        [{ amount:-100000,description:"Sandbox manual refund simulation" }]);
      const direct = (await db.query<{id:string; price:number}>("SELECT p.id,r.base_price price FROM products p JOIN pricing_rules r ON r.product_id=p.id WHERE p.fleet_vehicle_id=$1",[id])).rows[0];
      assert.equal(direct.price,425000);
      async function directlyBook(key: string, productId = direct.id, date = "2027-01-09", amount = direct.price, demoAllowed = false) {
        return db.query<{id:string}>(
          "SELECT reserve_fleet_aware_booking($1)->'booking'->>'id' AS id",
          [JSON.stringify({ user_id:buyer,product_id:productId,service_date:date,payment_environment:"sandbox",fleet_demo_allowed:demoAllowed,start_time:"08:00",num_units:1,num_passengers:2,
            pickup_zone_id:"",pickup_address:"Uji",promo_id:"",promo_code:"",base_price:amount,pickup_cost:0,subtotal:amount,
            discount_amount:0,total_amount:amount,dp_amount:Math.round(amount*0.3),dp_percentage:3000,contact_name:"Uji",contact_email:"buyer@example.test",
            contact_phone:"081000000000",payment_choice:"dp",notes:"",price_snapshot:{},product_snapshot:{duration_minutes:720},
            terms_snapshot:{},confirmation_hours:24,idempotency_key:key,request_hash:"fleet-test" })],
        );
      }
      const directKey = randomUUID();
      await db.exec("SET LOCAL ROLE service_role");
      const { rows: [rental] } = await directlyBook(directKey);
      assert.deepEqual((await directlyBook(directKey)).rows,[rental]);
      await db.exec("SAVEPOINT competing_rental");
      await assert.rejects(directlyBook(randomUUID()), /duplicate key|unique constraint/);
      await db.exec("ROLLBACK TO competing_rental; RELEASE SAVEPOINT competing_rental; RESET ROLE");
      assert.deepEqual((await db.query("SELECT owner_base_price,advertised_sale_price FROM fleet_booking_units WHERE booking_id=$1",[rental.id])).rows,
        [{owner_base_price:350000,advertised_sale_price:425000}]);
      const { rows: [packageProduct] } = await db.query<{product_id:string}>("SELECT product_id FROM bookings WHERE id=$1", [dp.id]);
      const manualDate = "2027-01-11";
      assert.deepEqual((await db.query("SELECT available_units,needs_confirmation FROM fleet_product_calendar($1,$2,$2)", [packageProduct.product_id,manualDate])).rows,
        [{available_units:0,needs_confirmation:true}]);
      await db.exec("SET LOCAL ROLE service_role");
      const { rows: [manual] } = await directlyBook(randomUUID(), packageProduct.product_id, manualDate);
      await db.exec("RESET ROLE");
      assert.equal((await state(manual)).status, "pending_review");
      assert.deepEqual((await db.query("SELECT vehicle_id FROM fleet_booking_units WHERE booking_id=$1",[manual.id])).rows,[]);
      assert.deepEqual((await db.query("SELECT vehicle_id FROM fleet_booking_capacity WHERE booking_id=$1",[manual.id])).rows,[]);
      await rejectsAs(owner, () => db.query("SELECT admin_set_fleet_package_vehicles($1,$2::uuid[])",[packageProduct.product_id,[id]]), /Admin required/);
      await asFleetActor(admin, () => db.query("SELECT admin_set_fleet_package_vehicles($1,$2::uuid[])",[packageProduct.product_id,[id]]));
      const countOn = (date: string, passengers: number) => db.query("SELECT fleet_product_open_units($1,$2,'08:00',$3) AS units",
        [packageProduct.product_id,date,passengers]);
      assert.deepEqual((await countOn("2027-01-09",2)).rows,[{units:0}]);
      assert.deepEqual((await countOn("2027-01-10",7)).rows,[{units:0}]);
      assert.deepEqual((await countOn("2027-01-10",2)).rows,[{units:1}]);
      await db.exec(await readFile(new URL("042_public_availability_search.sql", migrations), "utf8"));
      const search = (ids: string[], first: string, last: string, passengers: number, calendar = false) => db.query<{
        product_id: string | null; service_date: string; needs_confirmation: boolean;
      }>(
        "SELECT product_id, service_date::text, needs_confirmation FROM fleet_search_calendar($1,$2,$3,$4,false,$5) ORDER BY service_date,product_id",
        [ids, first, last, passengers, calendar],
      );
      const openDate = "2027-01-12";
      const closedDate = "2027-01-13";
      await asFleetActor(owner, () => db.query("SELECT set_fleet_calendar_days($1,$2,$2,'maintenance','Servis')", [id, closedDate]));
      const productIds = [direct.id, packageProduct.product_id];
      assert.deepEqual((await search(productIds, openDate, closedDate, 2)).rows.map((row) => row.service_date), [openDate, openDate]);
      assert.deepEqual((await search(productIds, openDate, closedDate, 2, true)).rows,
        [{ product_id: null, service_date: openDate, needs_confirmation: false }]);
      assert.deepEqual((await search(productIds, openDate, closedDate, 7)).rows, []);
      await asFleetActor(owner, () => db.query("SELECT set_fleet_calendar_days($1,$2,$2,'available','')", [id, closedDate]));
      assert.deepEqual((await search([direct.id], closedDate, closedDate, 2)).rows,
        [{ product_id: direct.id, service_date: closedDate, needs_confirmation: false }]);
      await db.query("INSERT INTO blackout_dates(product_id,date,reason) VALUES ($1,$2,'Ditutup admin')", [direct.id, closedDate]);
      assert.deepEqual((await search([direct.id], closedDate, closedDate, 2)).rows, []);
      await db.exec("SET LOCAL ROLE service_role");
      const packageKey = randomUUID();
      const { rows:[packageBooking] } = await directlyBook(packageKey, packageProduct.product_id, "2027-01-10");
      assert.deepEqual((await directlyBook(packageKey, packageProduct.product_id, "2027-01-10")).rows,[packageBooking]);
      await db.exec("SAVEPOINT conflicting_booking");
      await assert.rejects(directlyBook(randomUUID(), direct.id, "2027-01-10"), /duplicate key|unique constraint/);
      await db.exec("ROLLBACK TO conflicting_booking; RELEASE SAVEPOINT conflicting_booking; RESET ROLE");
      assert.deepEqual((await db.query("SELECT vehicle_id FROM fleet_booking_units WHERE booking_id=$1",[packageBooking.id])).rows,[]);
      await asFleetActor(admin, () => db.query("SELECT approve_booking($1)",[packageBooking.id]));
      assert.equal((await state(packageBooking)).status,"approved");
      const { rows:[late] } = await db.query<{order_id:string;expected_amount:number}>(
        "UPDATE payment_attempts SET expires_at=now()-interval '3 hours' WHERE booking_id=$1 RETURNING midtrans_order_id AS order_id,expected_amount", [packageBooking.id]);
      assert.equal((await notify(publish(late.order_id, late.expected_amount))).status,200);
      assert.equal((await state(packageBooking)).credits,0);
      assert.deepEqual(await emailEvents(packageBooking,"payment:*"),[]);
      assert.deepEqual((await db.query("SELECT process_result FROM webhook_events WHERE order_id=$1",[late.order_id])).rows,
        [{process_result:"requires_reconciliation_after_deadline"}]);
      const reviews = () => db.query("SELECT order_id,expected_amount FROM get_booking_late_payment_reviews($1)", [[packageBooking.id]]);
      await rejectsAs(buyer, reviews, /Admin required/);
      assert.deepEqual((await asFleetActor(admin, reviews)).rows,
        [{order_id:late.order_id,expected_amount:late.expected_amount}]);
      await asFleetActor(admin, () => db.query("SELECT reject_booking($1,'Tidak tersedia')",[packageBooking.id]));
      assert.deepEqual((await countOn("2027-01-10",2)).rows,[{units:1}]);
      await db.query("UPDATE bookings SET status='completed',amount_paid=150000,outstanding=350000,balance_payment_expires_at=now()-interval '1 hour' WHERE id=$1",[dp.id]);
      await db.exec("SAVEPOINT closed_deadline");
      await assert.rejects(db.query("SELECT prepare_balance_payment($1,$2,$3)",[dp.id,buyer,randomUUID()]), /deadline expired/);
      await db.exec("ROLLBACK TO closed_deadline; RELEASE SAVEPOINT closed_deadline");
      await asFleetActor(admin, () => db.query("SELECT admin_extend_balance_deadline($1,now()+interval '1 day','Tenggat uji')",[dp.id]));
      const { rows:[balanceInvoice] } = await db.query(
        "SELECT (prepare_balance_payment($1,$2,$3)->'attempt'->>'expected_amount')::integer AS amount",[dp.id,buyer,randomUUID()]);
      assert.deepEqual(balanceInvoice,{amount:350000});
      const seed = (await readFile(new URL("../scripts/seed-fleet-demo.sql", import.meta.url), "utf8"))
        .replace(/^BEGIN;\r?$/m, "").replace(/^COMMIT;\r?$/m, "");
      const emailCount = (await db.query("SELECT count(*) FROM transactional_email_outbox")).rows;
      await db.exec(seed);
      assert.deepEqual((await db.query("SELECT publication_status,count(*)::int FROM fleet_vehicles WHERE is_fixture GROUP BY 1 ORDER BY 1")).rows,
        [{publication_status:"draft",count:1},{publication_status:"pending",count:1},{publication_status:"published",count:2}]);
      assert.deepEqual((await db.query("SELECT id,sale_price FROM public_fleet_catalog(NULL,6)")).rows,[{id,sale_price:425000}]);
      assert.equal((await db.query("SELECT id FROM public_fleet_catalog(NULL,1,true) WHERE is_fixture")).rows.length,2);
      await db.exec(seed);
      assert.equal((await db.query("SELECT id FROM fleet_vehicles WHERE is_fixture")).rows.length,4);
      assert.deepEqual((await db.query("SELECT count(*) FROM transactional_email_outbox")).rows,emailCount);
      assert.deepEqual((await asFleetActor(buyer, () => db.query("SELECT * FROM get_my_fleet_trips()"))).rows,[]);
      assert.equal((await asFleetActor(owner, () => db.query("SELECT * FROM get_my_fleet_trips()"))).rows.length,2);
      const { rows: [demo] } = await db.query<{ id:string; amount:number }>(
        "SELECT p.id,r.base_price AS amount FROM products p JOIN fleet_vehicles v ON v.id=p.fleet_vehicle_id JOIN pricing_rules r ON r.product_id=p.id WHERE v.is_fixture AND v.published IS NOT NULL ORDER BY p.id LIMIT 1",
      );
      await db.exec("SET LOCAL ROLE service_role; SAVEPOINT demo_unauthorized");
      await assert.rejects(directlyBook(randomUUID(),demo.id,"2027-02-08",demo.amount), /Vehicle is unavailable/);
      await db.exec("ROLLBACK TO demo_unauthorized; RELEASE SAVEPOINT demo_unauthorized");
      const { rows:[demoBooking] } = await directlyBook(randomUUID(),demo.id,"2027-02-08",demo.amount,true);
      await db.exec("RESET ROLE");
      assert.deepEqual((await db.query("SELECT fleet_demo_allowed FROM bookings WHERE id=$1",[demoBooking.id])).rows,[{fleet_demo_allowed:true}]);
      const otherOwner = randomUUID();
      await db.query("INSERT INTO auth.users(id,email) VALUES($1,'other-owner@example.test')",[otherOwner]);
      await db.query("INSERT INTO user_roles(user_id,role) VALUES($1,'owner')",[otherOwner]);
      assert.deepEqual((await asFleetActor(otherOwner, () => db.query("SELECT id FROM fleet_vehicles"))).rows,[]);
      assert.deepEqual((await asFleetActor(otherOwner, () => db.query("SELECT * FROM get_my_fleet_trips()"))).rows,[]);

      const payoutAccess = () => db.query("SELECT has_any_column_privilege('authenticated','public.payout_requests','INSERT') AS add, has_any_column_privilege('authenticated','public.payout_requests','UPDATE') AS edit");
      assert.deepEqual((await payoutAccess()).rows, [{add:true,edit:true}]);
      await db.exec(await readFile(new URL("034_retire_legacy_payout_writes.sql", migrations), "utf8"));
      assert.deepEqual((await payoutAccess()).rows, [{add:false,edit:false}]);
      await rejectsAs(otherOwner, () => slot("maintenance"), /Vehicle unavailable/);
      await rejectsAs(otherOwner, () => db.query("SELECT owner_save_fleet_vehicle($1,$2::jsonb,true)",[id,draft]), /Vehicle unavailable/);

      for (const file of [
        "035_publication_pickup_areas.sql", "036_article_views_and_scheduled_visibility.sql",
        "037_buyer_cancel_unpaid_booking.sql", "038_seed_empty_publication_pickups.sql",
        "040_admin_catalog_publication.sql",
      ]) {
        await db.exec(await readFile(new URL(file, migrations), "utf8"));
      }

      await fleetTest.test("Admin saves public card location, order and Best Seller together", async () => {
        const { rows: [{ payload }] } = await db.query<{ payload: Record<string, unknown> }>(`
          SELECT to_jsonb(p) || jsonb_build_object('base_price', 650000) AS payload
          FROM products p WHERE id=$1
        `, [product]);
        const values = { ...payload, route_name: "Taman Nasional Baluran", sort_order: 0 };
        const save = (bestSeller: boolean) => db.query(
          "SELECT save_admin_catalog_product($1::jsonb,$2,$3)", [JSON.stringify(values), product, bestSeller],
        );
        const publication = () => db.query(
          "SELECT route_name, sort_order, is_best_seller FROM products WHERE id=$1", [product],
        );
        const before = (await publication()).rows;
        await rejectsAs(buyer, () => save(true), /Admin required/);
        await rejectsAs(owner, () => save(true), /Admin required/);
        assert.deepEqual((await publication()).rows, before);
        await asFleetActor(admin, () => save(true));
        assert.deepEqual((await publication()).rows, [
          { route_name: "Taman Nasional Baluran", sort_order: 0, is_best_seller: true },
        ]);
        await asFleetActor(admin, () => save(false));
        assert.deepEqual((await publication()).rows, [
          { route_name: "Taman Nasional Baluran", sort_order: 0, is_best_seller: false },
        ]);
      });

      await db.exec(await readFile(new URL("041_unique_catalog_positions.sql", migrations), "utf8"));
      await fleetTest.test("catalog positions normalize, move without duplicates, and survive ordinary edits", async () => {
        const positions = async () => (await db.query<{ id: string; sort_order: number }>(
          "SELECT id,sort_order FROM products WHERE catalog_position IS NOT NULL ORDER BY sort_order",
        )).rows;
        const original = await positions();
        assert.ok(original.length > 1);
        assert.deepEqual(original.map((entry) => entry.sort_order), original.map((_, i) => i + 1));
        const moved = original.at(-1)!;
        const move = () => db.query("SELECT move_admin_catalog_product($1,1)", [moved.id]);
        await rejectsAs(owner, move, /Admin required/);
        await asFleetActor(admin, move);
        assert.deepEqual((await positions()).map(({ id }) => id), [moved.id, ...original.slice(0, -1).map(({ id }) => id)]);
        await db.exec("SET CONSTRAINTS products_catalog_position_unique IMMEDIATE");
        await db.query("UPDATE products SET default_start_time='06:00, 08:30' WHERE id=$1", [moved.id]);
        await asFleetActor(admin, () => db.query(`
          SELECT save_admin_catalog_product(to_jsonb(p) || '{"sort_order":99,"default_start_time":"08:00","base_price":650000}'::jsonb, p.id, true)
          FROM products p WHERE p.id=$1
        `, [moved.id]));
        assert.deepEqual((await db.query("SELECT sort_order,default_start_time FROM products WHERE id=$1", [moved.id])).rows, [
          { sort_order: 1, default_start_time: "06:00, 08:30" },
        ]);
        await db.exec("SAVEPOINT duplicate_catalog_position");
        try {
          await assert.rejects(db.query("UPDATE products SET sort_order=1 WHERE id=$1", [original[0].id]), /products_catalog_position_unique/);
        } finally {
          await db.exec("ROLLBACK TO duplicate_catalog_position; RELEASE SAVEPOINT duplicate_catalog_position; SET CONSTRAINTS products_catalog_position_unique DEFERRED");
        }
      });

      await fleetTest.test("new publication gets independent free and paid pickup options", async () => {
        const { rows: [publication] } = await db.query<{ id: string }>(`
          INSERT INTO products (name,slug,service_type,status,is_sample_data)
          VALUES ('Pickup fixture','pickup-fixture','paket_rute','active',false) RETURNING id`);
        const choices = () => db.query<{ id: string; additional_cost: number }>(
          "SELECT id,additional_cost FROM pickup_zones WHERE product_id=$1 AND is_active ORDER BY id", [publication.id]);
        const { rows } = await choices();
        assert.ok(rows.some((area) => area.additional_cost === 0));
        assert.ok(rows.some((area) => area.additional_cost > 0));
        await db.query("SELECT seed_publication_pickups($1)", [publication.id]);
        assert.deepEqual((await choices()).rows, rows);
      });

      await fleetTest.test("Owner can select available colors only for their own fleet", async () => {
        const key = "fleet_colors:armada:" + id;
        await db.query("INSERT INTO site_settings(key,value) VALUES ($1,$2::jsonb) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [
          key, JSON.stringify({ available: ["putih"], custom: [{ name: "Biru tua", swatch: "#123456" }] }),
        ]);
        const selectColors = (colors: string[]) => db.query("SELECT owner_set_fleet_colors($1,$2::text[])", [id, colors]);
        await rejectsAs(buyer, () => selectColors(["putih"]), /Owner required/);
        await rejectsAs(otherOwner, () => selectColors(["putih"]), /Vehicle unavailable/);
        await rejectsAs(owner, () => selectColors(["Warna tidak terdaftar"]), /Invalid color/);
        await asFleetActor(owner, () => selectColors(["Biru tua"]));
        const { rows: [setting] } = await db.query<{ value: unknown }>("SELECT value FROM site_settings WHERE key=$1", [key]);
        assert.deepEqual(setting.value, { available: ["Biru tua"], custom: [{ name: "Biru tua", swatch: "#123456" }] });
      });

      await db.exec(await readFile(new URL("049_fleet_catalog_visibility.sql", migrations), "utf8"));
      await db.exec(await readFile(new URL("050_booking_alternative_offers.sql", migrations), "utf8"));
      await fleetTest.test("alternative offer is scoped, rechecks fleet, and opens one payment on Buyer acceptance", async () => {
        await db.exec("SAVEPOINT alternative_test");
        try {
          const search = () => db.query<{id:string}>("SELECT id FROM admin_booking_alternative_candidates($1,'2027-03-06','08:00')",[rental.id]);
          await rejectsAs(owner, search, /Admin required/);
          assert.deepEqual((await asFleetActor(admin,search)).rows,[{id}]);
          const send = () => db.query("SELECT admin_offer_booking_alternative($1,'2027-03-06','08:00',$2::uuid[],'Jadwal alternatif',48)",[rental.id,[id]]);
          await rejectsAs(buyer,send,/Admin required/);
          await asFleetActor(admin,send);
          const offers = () => db.query<{id:string}>("SELECT id FROM booking_alternative_offers WHERE booking_id=$1 AND status='pending'",[rental.id]);
          assert.deepEqual((await asFleetActor(owner,offers)).rows,[]);
          const {rows:[offer]}=await asFleetActor(buyer,offers);
          const accept = () => db.query("SELECT buyer_respond_booking_alternative($1,true)",[offer.id]);
          await rejectsAs(owner,accept,/Buyer required|query returned no rows/);
          await asFleetActor(owner,()=>db.query("SELECT set_fleet_calendar_days($1,'2027-03-06','2027-03-06','maintenance','Uji')",[id]));
          await rejectsAs(buyer,accept,/Fleet unavailable/);
          await asFleetActor(owner,()=>db.query("SELECT set_fleet_calendar_days($1,'2027-03-06','2027-03-06','available','')",[id]));
          await asFleetActor(buyer,accept);
          await asFleetActor(buyer,accept);
          assert.deepEqual((await db.query("SELECT status,service_date::text AS date,total_amount FROM bookings WHERE id=$1",[rental.id])).rows,[{status:"approved",date:"2027-03-06",total_amount:425000}]);
          assert.deepEqual((await db.query("SELECT purpose,expected_amount FROM payment_attempts WHERE booking_id=$1",[rental.id])).rows,[{purpose:"dp",expected_amount:127500}]);
          assert.deepEqual((await db.query("SELECT service_date::text AS date FROM fleet_calendar_days WHERE booking_id=$1",[rental.id])).rows,[{date:"2027-03-06"}]);
          await db.exec("SET LOCAL ROLE service_role");
          const { rows:[originalPackage] } = await directlyBook(randomUUID(),packageProduct.product_id,"2027-03-07");
          await db.exec("RESET ROLE");
          const otherDraft = JSON.stringify({...JSON.parse(draft),name:"Trooper Alternatif"});
          const {rows:[replacement]}=await asFleetActor(owner,()=>db.query<{id:string}>("SELECT owner_save_fleet_vehicle(NULL,$1::jsonb,true) AS id",[otherDraft]));
          await asFleetActor(admin,()=>db.query("SELECT admin_review_fleet_vehicle($1,$2::jsonb,'approve',425000,'')",[replacement.id,otherDraft]));
          await asFleetActor(admin,()=>db.query("SELECT admin_set_fleet_package_vehicles($1,$2::uuid[])",[packageProduct.product_id,[id,replacement.id]]));
          await asFleetActor(admin,()=>db.query("SELECT admin_offer_booking_alternative($1,'2027-03-07','08:00',$2::uuid[],'Ganti Jeep',48)",[originalPackage.id,[replacement.id]]));
          const {rows:[replacementOffer]}=await asFleetActor(buyer,()=>db.query<{id:string}>("SELECT id FROM booking_alternative_offers WHERE booking_id=$1 AND status='pending'",[originalPackage.id]));
          await asFleetActor(buyer,()=>db.query("SELECT buyer_respond_booking_alternative($1,true)",[replacementOffer.id]));
          assert.deepEqual((await db.query("SELECT vehicle_id FROM fleet_calendar_days WHERE booking_id=$1",[originalPackage.id])).rows,[{vehicle_id:replacement.id}]);
          assert.equal((await state(originalPackage)).status,"approved");
        } finally { await db.exec("ROLLBACK TO alternative_test; RELEASE SAVEPOINT alternative_test"); }
      });
      await fleetTest.test("approved public fleet is visible while drafts, demo and suspended owners stay protected", async () => {
        const productFor = (vehicleId:string) => db.query<{id:string}>("SELECT id FROM products WHERE fleet_vehicle_id=$1",[vehicleId]);
        const {rows:[real]}=await productFor(id);
        const {rows:[demo]}=await db.query<{id:string}>("SELECT p.id FROM products p JOIN fleet_vehicles v ON v.id=p.fleet_vehicle_id WHERE v.is_fixture AND v.published IS NOT NULL LIMIT 1");
        const publicRows=()=>db.query("SELECT id FROM products WHERE id=ANY($1::uuid[]) ORDER BY id",[[real.id,demo.id]]);
        await db.exec("SET LOCAL ROLE anon");
        try {
          assert.deepEqual((await publicRows()).rows,[{id:real.id}]);
          assert.equal((await db.query<{allowed:boolean}>("SELECT has_function_privilege('anon','public.public_fleet_catalog(date,integer,boolean)','EXECUTE') AS allowed")).rows[0].allowed,false);
        } finally { await db.exec("RESET ROLE"); }
        assert.deepEqual((await asFleetActor(buyer,publicRows)).rows,[{id:real.id}]);
        assert.equal((await asFleetActor(admin,publicRows)).rows.length,2);
        await db.exec("SAVEPOINT hidden_owner");
        try {
          await db.query("UPDATE profiles SET account_status='blocked' WHERE id=$1",[owner]);
          await db.exec("SET LOCAL ROLE anon");
          assert.deepEqual((await publicRows()).rows,[]);
        } finally { await db.exec("ROLLBACK TO hidden_owner; RELEASE SAVEPOINT hidden_owner; RESET ROLE"); }
      });

      await fleetTest.test("approved daily rental appears immediately and deactivation hides it", async () => {
        await db.exec("SAVEPOINT daily_publication");
        try {
          const payload=JSON.stringify({...JSON.parse(draft),name:"Armada Harian Uji",service_kind:"harian",route_name:""});
          const {rows:[daily]}=await asFleetActor(owner,()=>db.query<{id:string}>("SELECT owner_save_fleet_vehicle(NULL,$1::jsonb,true) AS id",[payload]));
          const publicDaily=()=>db.query("SELECT name,service_type FROM products WHERE fleet_vehicle_id=$1",[daily.id]);
          await db.exec("SET LOCAL ROLE anon");
          try { assert.deepEqual((await publicDaily()).rows,[]); } finally { await db.exec("RESET ROLE"); }
          await asFleetActor(admin,()=>db.query("SELECT admin_review_fleet_vehicle($1,$2::jsonb,'approve',425000,'')",[daily.id,payload]));
          await db.exec("SET LOCAL ROLE anon");
          try { assert.deepEqual((await publicDaily()).rows,[{name:"Armada Harian Uji",service_type:"harian_sopir"}]); } finally { await db.exec("RESET ROLE"); }
          await db.query("UPDATE products SET status='inactive' WHERE fleet_vehicle_id=$1",[daily.id]);
          await db.query("UPDATE fleet_vehicles SET published=published WHERE id=$1",[daily.id]);
          await db.exec("SET LOCAL ROLE anon");
          try { assert.equal((await publicDaily()).rows.length,1); } finally { await db.exec("RESET ROLE"); }
          await asFleetActor(admin,()=>db.query("SELECT admin_review_fleet_vehicle($1,'{}','deactivate',0,'')",[daily.id]));
          await db.exec("SET LOCAL ROLE anon");
          try { assert.deepEqual((await publicDaily()).rows,[]); } finally { await db.exec("RESET ROLE"); }
        } finally { await db.exec("ROLLBACK TO daily_publication; RELEASE SAVEPOINT daily_publication; RESET ROLE"); }
      });

      await fleetTest.test("Owner manages pickup choices only for their published fleet", async () => {
        const {rows:[own]}=await db.query<{id:string}>("SELECT id FROM products WHERE fleet_vehicle_id=$1",[id]);
        const add=(productId:string)=>db.query("SELECT owner_save_pickup_area($1,NULL,'save','Uji Owner','Catatan',25000)",[productId]);
        await rejectsAs(buyer,()=>add(own.id),/Owner required/);
        await rejectsAs(otherOwner,()=>add(own.id),/Vehicle unavailable/);
        await rejectsAs(owner,()=>add(product),/Vehicle unavailable/);
        await asFleetActor(owner,()=>add(own.id));
        const {rows:[area]}=await db.query<{id:string}>("SELECT id FROM pickup_zones WHERE product_id=$1 AND name='Uji Owner'",[own.id]);
        await asFleetActor(owner,()=>db.query("SELECT owner_save_pickup_area($1,$2,'save','Uji revisi','',0)",[own.id,area.id]));
        assert.deepEqual((await db.query("SELECT name,additional_cost FROM pickup_zones WHERE id=$1",[area.id])).rows,[{name:"Uji revisi",additional_cost:0}]);
        await asFleetActor(owner,()=>db.query("SELECT owner_save_pickup_area($1,$2,'remove','','',0)",[own.id,area.id]));
        assert.deepEqual((await db.query("SELECT is_active FROM pickup_zones WHERE id=$1",[area.id])).rows,[{is_active:false}]);
      });

      await fleetTest.test("pickup areas isolate publications, validate prices and preserve referenced rows", async () => {
        const booking = await reserve("full", "2027-09-21");
        const { rows: [area] } = await db.query<{ id: string }>(
          "INSERT INTO pickup_zones(product_id,name,additional_cost) VALUES ($1,'Area uji',12000) RETURNING id", [product]);
        const { rows: [other] } = await db.query<{ id: string }>(
          "INSERT INTO pickup_zones(product_id,name) SELECT id,'Area lain' FROM products WHERE id<>$1 LIMIT 1 RETURNING id", [product]);
        const update = (areaId: string, cost: number) =>
          db.query("UPDATE quotes SET pickup_zone_id=$2,pickup_cost=$3 WHERE id=(SELECT quote_id FROM bookings WHERE id=$1)", [booking.id, areaId, cost]);
        await db.exec("SAVEPOINT pickup_check");
        await assert.rejects(update(other.id, 0), /Pickup area unavailable/);
        await db.exec("ROLLBACK TO pickup_check");
        await assert.rejects(update(area.id, 0), /Pickup area unavailable/);
        await db.exec("ROLLBACK TO pickup_check");
        await update(area.id, 12000);
        await db.query("UPDATE pickup_zones SET is_active=false WHERE id=$1", [area.id]);
        await assert.rejects(update(area.id, 12000), /Pickup area unavailable/);
        await db.exec("ROLLBACK TO pickup_check; RELEASE SAVEPOINT pickup_check");
      });

      await fleetTest.test("article totals count published and due articles and are visible only to Admin", async () => {
        const seed = await db.query<{ id: string; slug: string }>(`INSERT INTO articles(title,slug,content,status,scheduled_at) VALUES
          ('Jadwal lewat','test-due','[]','draft',now()-interval '1 minute'),
          ('Jadwal nanti','test-future','[]','draft',now()+interval '1 day'),
          ('Draf','test-plain-draft','[]','draft',NULL)
          RETURNING id,slug`);
        await db.exec("SET LOCAL ROLE anon");
        assert.deepEqual((await db.query("SELECT slug FROM articles WHERE slug LIKE 'test-%' ORDER BY slug")).rows, [{ slug: "test-due" }]);
        await db.exec("RESET ROLE");
        await rejectsAs(buyer, () => db.query("SELECT record_article_view($1)", [seed.rows[0].id]), /permission denied/);
        await db.exec("SET LOCAL ROLE service_role");
        for (const article of [...seed.rows, seed.rows[0]]) await db.query("SELECT record_article_view($1)", [article.id]);
        await db.exec("RESET ROLE");
        assert.deepEqual((await asFleetActor(admin, () => db.query("SELECT article_id,views::int FROM article_view_counts"))).rows, [{ article_id: seed.rows[0].id, views: 2 }]);
        assert.deepEqual((await asFleetActor(buyer, () => db.query("SELECT article_id FROM article_view_counts"))).rows, []);
      });

      await fleetTest.test("Buyer cancels an unpaid booking once while paid orders still require review", async () => {
        const date = "2027-09-22";
        await db.query("INSERT INTO sales_quotas(product_id,date,max_units) VALUES($1,$2,5)", [product, date]);
        const unpaid = await reserve("full", date);
        const paid = await reserve("dp", date);
        await db.query("UPDATE bookings SET status='payment_received',amount_paid=150000 WHERE id=$1", [paid.id]);
        const cancel = (id: string) => db.query("SELECT request_booking_cancellation($1,'Ubah rencana')", [id]);
        await rejectsAs(owner, () => cancel(unpaid.id), /Booking unavailable|Buyer required/i);
        await asFleetActor(buyer, () => cancel(unpaid.id));
        await asFleetActor(buyer, () => cancel(unpaid.id));
        await asFleetActor(buyer, () => cancel(paid.id));
        const state = (id: string) => asFleetActor(admin, () => db.query(`SELECT b.status AS booking, c.status AS request
          FROM bookings b JOIN booking_cancellation_requests c ON b.id=c.booking_id WHERE b.id=$1`, [id]));
        assert.deepEqual((await state(unpaid.id)).rows, [{ booking: "cancelled_by_buyer", request: "approved" }]);
        assert.deepEqual((await state(paid.id)).rows, [{ booking: "payment_received", request: "pending" }]);
        assert.deepEqual((await db.query("SELECT booked_units FROM sales_quotas WHERE product_id=$1 AND date=$2", [product, date])).rows, [{ booked_units: 1 }]);
        assert.deepEqual((await db.query("SELECT count(*)::int AS events FROM booking_status_history WHERE booking_id=$1 AND new_status='cancelled_by_buyer'", [unpaid.id])).rows, [{ events: 1 }]);
      });
    } finally {
      await db.exec("ROLLBACK");
    }
  });

  await t.test("client session identities cannot escalate or execute backend RPCs", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`BEGIN; SET LOCAL SESSION AUTHORIZATION ${role}; SAVEPOINT role_probe`);
      try {
        await assert.rejects(db.exec("SET ROLE service_role"), /permission denied/i);
        for (const query of ["TRUNCATE bookings", "SELECT apply_midtrans_event('{}')",
          "SELECT prepare_initial_payment(NULL,NULL,NULL)", "SELECT prepare_balance_payment(NULL,NULL,NULL)"]) {
          await db.exec("ROLLBACK TO role_probe");
          await assert.rejects(db.exec(query), /permission denied/i);
        }
      } finally {
        await db.exec("ROLLBACK");
      }
    }
  });
});
