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
    assert.equal(url.href, "https://supabase.example.test/rest/v1/rpc/apply_midtrans_event");
    rpcCalls++;
    const { p } = JSON.parse(String(init.body));
    try {
      await db.exec("SET ROLE service_role");
      const result = await db.query<{ result: object }>("SELECT apply_midtrans_event($1::jsonb) AS result", [JSON.stringify(p)]);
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
    const { rows: [row] } = await db.query(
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
