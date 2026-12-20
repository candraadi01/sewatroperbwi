import { assertSameOrigin, errorResponse } from "../src/lib/security/http";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { proxy, config as proxyConfig } from "../src/proxy";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { safeRedirectPath } from "../src/lib/security/redirect";
import { loginDestination } from "../src/lib/auth/login-destination";
import { GET as getAvailability } from "../src/app/api/schedule/availability/route";
import { GET as authCallback } from "../src/app/auth/callback/route";
import { POST as switchDemo } from "../src/app/api/auth/switch-demo/route";
import { POST as enrollOwner } from "../src/app/api/account/owner-enroll/route";
import { POST as changePassword } from "../src/app/api/account/password/route";
import { POST as simulatePayment } from "../src/app/api/payments/[code]/simulate/route";
import { mapBooking, preparePayment, type PaymentAttempt, type StoredBooking } from "../src/lib/services/booking";
import { getBookingPaymentState } from "../src/lib/booking-payment-state";
import {
  verifyMidtransSignature,
  isMidtransPaymentUrl,
  createSnapTransaction,
  getMidtransStatus,
} from "../src/lib/midtrans/snap";
import { calculateAmounts } from "../src/lib/pricing/calculation";
import {
  notificationSchema,
  createBookingSchema,
  dateSchema,
} from "../src/lib/validations/requests";

test("changing a password requires an active session and a same-origin request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("No Supabase call expected"));
  for (const [origin, status] of [["https://example.test", 401], ["https://other.test", 403]] as const) {
    const response = await changePassword(new Request("https://example.test/api/account/password", {
      method: "POST",
      headers: { origin, "Content-Type": "application/json" },
      body: JSON.stringify({ currentPassword: "test-old-password", newPassword: "test-new-password" }),
    }));
    assert.equal(response.status, status);
    assert.equal(response.headers.has("set-cookie"), false);
  }
  assert.equal(fetch.mock.callCount(), 0);
});
test("owner enrollment requires a signed-in account and same-origin request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => assert.fail("Unauthenticated enrollment must not write to Supabase"));
  const byOrigin = (origin: string) => enrollOwner(new Request("https://example.test/api/account/owner-enroll", { method: "POST", headers: { origin } }));
  assert.equal((await byOrigin("https://other.test")).status, 403);
  assert.equal((await byOrigin("https://example.test")).status, 401);
  assert.equal(fetch.mock.callCount(), 0);
});
test("legacy demo switch cannot create a session in development or production", (t) => {
  const env = process.env as Record<string, string | undefined>;
  const previous = { NODE_ENV: env.NODE_ENV, NEXT_PUBLIC_LOCAL_DEMO: env.NEXT_PUBLIC_LOCAL_DEMO };
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  });
  env.NEXT_PUBLIC_LOCAL_DEMO = "true";
  for (const environment of ["development", "production"]) {
    env.NODE_ENV = environment;
    const response = switchDemo();
    assert.equal(response.status, 404);
    assert.equal(response.headers.has("set-cookie"), false);
  }
});

test("legacy payment simulator rejects an unauthenticated POST", async () => {
  const request = new Request("https://example.test/api/payments/test/simulate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ paymentChoice: "full" }),
  });
  const response = await simulatePayment(request);
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "");
});

const unpaidBooking: StoredBooking = {
  id: "booking-test", booking_code: "TRP-20261203-AB12345678", user_id: "buyer-test",
  product_id: "product-test", product_snapshot: { name: "Paket Test" },
  service_date: "2027-01-01", start_time: "08:00", num_units: 1,
  num_passengers: 1, contact_name: "Test", contact_phone: "081000000000",
  contact_email: "buyer@example.test", pickup_address: "", payment_choice: "dp",
  total_amount: 500000, dp_amount: 150000, outstanding: 500000, amount_paid: 0,
  status: "approved", created_at: "2026-11-22", notes: "",
};
const pendingAttempt: PaymentAttempt = {
  id: "attempt-test", booking_id: unpaidBooking.id, midtrans_order_id: "order-test",
  purpose: "dp", expected_amount: 150000, snap_token: null,
  snap_redirect_url: null, status: "pending", paid_amount: 0,
};

test("buyer sees the saved DP and the locked invoice only until its deadline", () => {
  const initialOrder = mapBooking({ ...unpaidBooking, status: "pending_payment", payment_choice: "full", dp_amount: 125000 });
  assert.equal(initialOrder.amount_to_pay, 500000);
  assert.equal(initialOrder.dp_amount, 125000);
  assert.equal(initialOrder.locked_initial_payment, undefined);

  const expiresAt = "2026-12-29T10:00:00+07:00";
  const order = mapBooking({
    ...unpaidBooking, dp_amount: 125000, approval_expires_at: "2026-12-29T12:00:00+07:00",
    payment_attempts: [{ ...pendingAttempt, expected_amount: 125000, expires_at: expiresAt, choice_locked_at: "2026-12-28T10:00:00+07:00" }],
  });
  assert.deepEqual(order.locked_initial_payment, { choice: "dp", amount: 125000 });
  assert.equal(order.initial_payment_deadline, expiresAt);
  assert.equal(getBookingPaymentState(order, Date.parse(expiresAt) - 1).canPayInitial, true);
  assert.equal(getBookingPaymentState(order, Date.parse(expiresAt)).canPayInitial, false);

  const balance = getBookingPaymentState({
    ...order, booking_status: "payment_received", amount_paid: 125000, remaining_amount: 375000,
    balance_deadline: "2026-12-31T08:00:00+07:00",
  }, Date.parse(expiresAt));
  assert.equal(balance.canPayInitial, false);
  assert.equal(balance.canPayBalance, true);
});

test("Snap failure returns a safe error before any database write", async (t) => {
  const key = process.env.MIDTRANS_SERVER_KEY;
  process.env.MIDTRANS_SERVER_KEY = "unit-test-key";
  t.after(() => {
    if (key === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = key;
  });
  const booking = structuredClone(unpaidBooking);
  const attempt = { ...pendingAttempt };
  const originalState = structuredClone({ booking, attempt });
  const fetch = t.mock.method(globalThis, "fetch", async (url: string) => {
    assert.match(url, /^https:\/\/app\.(sandbox\.)?midtrans\.com\/snap\/v1\/transactions$/);
    return new Response("Internal gateway detail", { status: 502 });
  });

  const response = await preparePayment(booking, attempt).then(
    () => assert.fail("A failed Snap request must not return a payment link"),
    errorResponse,
  );
  assert.equal(response.status, 502);
  assert.deepEqual(await response.json(), {
    error: "Midtrans belum dapat membuka tagihan. Coba lagi atau hubungi admin.",
  });
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual({ booking, attempt }, originalState);
});

test("redirect allowlist rejects external paths and backslashes", () => {
  for (const value of [
    "//evil.test",
    "/\\evil.test",
    "/a/..//evil.test",
    "/a/%2e%2e//evil.test",
    "https://evil.test",
    "/a\nLocation:evil",
  ])
    assert.equal(safeRedirectPath(value), "/");
  assert.equal(
    safeRedirectPath("/checkout?quote_id=abc"),
    "/checkout?quote_id=abc",
  );
});
test("login keeps safe return destinations and chooses the portal by verified roles", () => {
  assert.equal(loginDestination("/", ["buyer", "admin"]), "/admin");
  assert.equal(loginDestination(null, ["owner"]), "/owner");
  assert.equal(loginDestination("/a/..//evil.test", ["buyer"]), "/buyer");
  assert.equal(loginDestination("/checkout?quote_id=abc", ["buyer"]), "/checkout?quote_id=abc");
  assert.equal(loginDestination("/buyer/checkout?quote_id=abc", ["buyer", "owner"]), "/buyer/checkout?quote_id=abc");
  assert.equal(loginDestination("/owner/jadwal", ["buyer"]), "/akses-ditolak?portal=owner");
  assert.equal(loginDestination("/owner/jadwal", ["owner"]), "/owner/jadwal");
  assert.equal(loginDestination("/auth/owner-enroll", ["buyer"]), "/auth/owner-enroll");
  assert.equal(loginDestination("/admin", ["owner"]), "/akses-ditolak?portal=admin");
  assert.equal(loginDestination("/admin", ["admin"]), "/admin");
});
test("OAuth return to the site root reaches the callback on the same origin", async () => {
  const result = await proxy(new NextRequest("https://example.test/?code=example-code"));
  assert.equal(result.headers.get("location"), "https://example.test/auth/callback?code=example-code");
  assert.equal(result.headers.get("cache-control"), "private, no-store");
});
test("an expired Buyer session refreshes on portal navigation and reaches the browser", async (t) => {
  const url = "https://project-auth-example.supabase.co";
  const oldUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const oldKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  process.env.NEXT_PUBLIC_SUPABASE_URL = url;
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
  t.after(() => {
    if (oldUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = oldKey;
  });
  const user = { id: "test-buyer", email: "buyer@example.test", app_metadata: { provider: "google" }, user_metadata: {} };
  const now = Math.floor(Date.now() / 1000);
  const refreshed = { access_token: "refreshed-access", refresh_token: "refreshed-refresh", expires_in: 3600, expires_at: now + 3600, user };
  const initial = { ...refreshed, access_token: "expired-access", refresh_token: "previous-refresh", expires_at: now - 600 };
  const cookieName = "sb-project-auth-example-auth-token";
  const fetch = t.mock.method(globalThis, "fetch", async (input: string | Request | URL) => {
    const requestUrl = new URL(typeof input === "object" && "url" in input ? input.url : input);
    if (requestUrl.pathname === "/auth/v1/token") {
      assert.equal(requestUrl.searchParams.get("grant_type"), "refresh_token");
      return Response.json(refreshed);
    }
    assert.equal(requestUrl.pathname, "/auth/v1/user");
    return Response.json(user);
  });
  assert.ok(proxyConfig.matcher.includes("/buyer/:path*"));
  assert.ok(proxyConfig.matcher.includes("/owner/:path*"));
  const result = await proxy(new NextRequest("https://example.test/buyer/profil", {
    headers: { cookie: `${cookieName}=base64-${Buffer.from(JSON.stringify(initial)).toString("base64url")}` },
  }));
  const cookie = result.cookies.get(cookieName);
  assert.ok(cookie);
  assert.match(Buffer.from(cookie.value.replace(/^base64-/, ""), "base64url").toString(), /refreshed-refresh/);
  assert.ok(result.headers.get("x-middleware-request-cookie")?.includes(cookie.value));
  assert.match(result.headers.get("cache-control") ?? "", /no-store/);
  assert.ok(fetch.mock.callCount() > 0);
});
test("OAuth cancellation returns to the login form without using an external redirect", async () => {
  const result = await authCallback(new Request("http://localhost:3000/auth/callback?error=access_denied&next=%2F%2Fevil.test"));
  assert.equal(result.status, 307);
  assert.equal(result.headers.get("location"), "http://localhost:3000/auth/login?error=access_denied&redirectTo=%2F");
});
test("webhook requires the signature secret and rejects API-key signatures", (t) => {
  for (const [name, value] of [
    ["MIDTRANS_SERVER_KEY", "unit-test-api-key"],
    ["MIDTRANS_SIGNATURE_SECRET_KEY", "unit-test-signature-secret"],
  ]) {
    const previous = process.env[name];
    process.env[name] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    });
  }
  const hash = createHash("sha512")
    .update("order200165000.00unit-test-signature-secret")
    .digest("hex");
  assert.equal(
    verifyMidtransSignature("order", "200", "165000.00", hash),
    true,
  );
  assert.equal(verifyMidtransSignature("order", "200", "1.00", hash), false);
  assert.equal(verifyMidtransSignature("order", "200", "165000.00", ""), false);
  const signedWithApiKey = createHash("sha512").update("order200165000.00unit-test-api-key").digest("hex");
  assert.equal(verifyMidtransSignature("order", "200", "165000.00", signedWithApiKey), false);
  delete process.env.MIDTRANS_SIGNATURE_SECRET_KEY;
  assert.equal(
    verifyMidtransSignature("order", "200", "165000.00", hash),
    false,
  );
  assert.equal(
    notificationSchema.safeParse({
      order_id: "order",
      transaction_status: "settlement",
    }).success,
    false,
  );
});
test("Snap checkout directs the Buyer back to the booking detail", async (t) => {
  for (const [key, value] of Object.entries({
    NEXT_PUBLIC_SITE_URL: "https://trooper.example.test",
    MIDTRANS_SANDBOX_WEBHOOK_URL: "https://trooper.example.test/api/webhooks/midtrans",
    MIDTRANS_SERVER_KEY: "fixture-server-key",
    NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION: "false",
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  const bookingCode = "TRP-20261203-AB12345678";
  const finish = "https://trooper.example.test/pesanan/" + bookingCode;
  const fetchMock = t.mock.method(globalThis, "fetch", async (input: string | URL, init?: RequestInit) => {
    assert.equal(String(input), "https://app.sandbox.midtrans.com/snap/v1/transactions");
    const body = JSON.parse(String(init?.body));
    assert.equal(body.callbacks.finish, finish);
    assert.equal(new Headers(init?.headers).get("x-override-notification"), "https://trooper.example.test/api/webhooks/midtrans");
    assert.deepEqual(body.gopay, { enable_callback: true, callback_url: finish });
    return Response.json({ token: "fixture-token", redirect_url: "https://app.sandbox.midtrans.com/snap/fixture" });
  });
  const request = {
    orderId: bookingCode + "-1", bookingCode, grossAmount: 150000,
    customerName: "Buyer Test", customerEmail: "buyer@example.test", customerPhone: "081000000000",
    items: [{ id: "trip", name: "Jeep", price: 150000, quantity: 1 }],
  };
  await createSnapTransaction(request);
  process.env.MIDTRANS_SANDBOX_WEBHOOK_URL = "https://other.example.test/api/webhooks/midtrans";
  await assert.rejects(createSnapTransaction(request), /URL webhook/);
  process.env.MIDTRANS_SANDBOX_WEBHOOK_URL = "https://trooper.example.test/api/webhooks/midtrans";
  await assert.rejects(preparePayment({} as StoredBooking, {
    snap_token: "old-test-token", snap_redirect_url: "https://app.midtrans.com/snap/live-checkout",
  } as PaymentAttempt), /mode pembayaran lain/);
  await assert.rejects(createSnapTransaction({ ...request, bookingCode: "../other" }), /URL kembali/);
  process.env.NEXT_PUBLIC_SITE_URL = "https://user:password@trooper.example.test";
  await assert.rejects(createSnapTransaction(request), /URL kembali/);
  assert.equal(fetchMock.mock.callCount(), 1);
});
test("only official payment hosts accepted", () => {
  assert.equal(
    isMidtransPaymentUrl("https://app.sandbox.midtrans.com/snap/v2/token"),
    true,
  );
  for (const url of [
    "javascript:alert(1)",
    "https://app.midtrans.com.evil.test",
    "http://app.midtrans.com",
    "https://evil.test",
  ])
    assert.equal(isMidtransPaymentUrl(url), false);
});
test("integer pricing, discount and small-total DP remain bounded", () => {
  assert.deepEqual(calculateAmounts(550000, 2, 50000, 100000, 3000), {
    subtotal: 1100000,
    pickup: 100000,
    total: 1100000,
    dp: 330000,
    remaining: 770000,
  });
  assert.equal(calculateAmounts(1, 1, 0, 0, 3000).dp, 1);
  assert.equal(calculateAmounts(550000, 1, 0, 0, 3000, 900000).dp, 550000);
  assert.throws(() => calculateAmounts(10, 1.5, 0, 0, 3000));
  assert.throws(() => calculateAmounts(-1, 1, 0, 0, 3000));
});
test("strict checkout rejects fabricated price fields and invalid dates", () => {
  assert.equal(dateSchema.safeParse("2026-02-31").success, false);
  assert.equal(
    createBookingSchema.safeParse({ amount_paid: 999999 }).success,
    false,
  );
});

test("checkout requires choosing a pickup area", () => {
  const id = "b1000000-0000-0000-0000-000000000002";
  const booking = {
    productId: id, serviceDate: "2027-01-01", numUnits: 1, numPassengers: 1,
    contactName: "Buyer Test", contactPhone: "081000000000", contactEmail: "buyer@example.test",
    paymentChoice: "dp", termsAccepted: true,
    idempotencyKey: "9894c933-0587-404f-bfe1-17317b697a6c", expectedTotal: 500000,
  };
  const missing = createBookingSchema.safeParse(booking);
  assert.equal(missing.success, false);
  if (!missing.success) assert.deepEqual(missing.error.issues.map(({ path }) => path), [["pickupZoneId"]]);
  assert.equal(createBookingSchema.safeParse({ ...booking, pickupZoneId: id }).success, true);
});

test("canonical provider status is read from fixed endpoint and rejects order mismatch", async () => {
  const original = globalThis.fetch;
  const oldKey = process.env.MIDTRANS_SERVER_KEY;
  process.env.MIDTRANS_SERVER_KEY = "unit-test-key";
  try {
    globalThis.fetch = async (input) => {
      assert.equal(
        String(input),
        "https://api.sandbox.midtrans.com/v2/order%2Ftest/status",
      );
      return new Response(
        JSON.stringify({
          order_id: "order/test",
          status_code: "201",
          gross_amount: "165000.00",
          transaction_status: "pending",
        }),
      );
    };
    const status = await getMidtransStatus("order/test");
    assert.equal(status.transaction_status, "pending");
    globalThis.fetch = async () =>
      new Response(
        JSON.stringify({
          order_id: "other",
          status_code: "200",
          gross_amount: "165000.00",
          transaction_status: "settlement",
        }),
      );
    await assert.rejects(getMidtransStatus("order/test"));
  } finally {
    globalThis.fetch = original;
    if (oldKey === undefined) delete process.env.MIDTRANS_SERVER_KEY;
    else process.env.MIDTRANS_SERVER_KEY = oldKey;
  }
});

test("same-origin writes accept TLS proxy host but reject cross-site and missing origins", () => {
  assert.doesNotThrow(() =>
    assertSameOrigin(
      new Request("http://localhost/api/test", {
        headers: {
          host: "sewatroperbwi.vercel.app",
          origin: "https://sewatroperbwi.vercel.app",
        },
      }),
    ),
  );
  assert.doesNotThrow(() =>
    assertSameOrigin(
      new Request("http://localhost:3000/api/test", {
        headers: { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" },
      }),
    ),
  );
  for (const origin of [
    "https://evil.test",
    "null",
    "https://sewatroperbwi.vercel.app.evil.test",
  ])
    assert.throws(() =>
      assertSameOrigin(
        new Request("http://localhost/api/test", {
          headers: { host: "sewatroperbwi.vercel.app", origin },
        }),
      ),
    );
  assert.throws(() =>
    assertSameOrigin(new Request("https://sewatroperbwi.vercel.app/api/test")),
  );
});

test("public calendar accepts legacy PostgreSQL package IDs and preserves manual review", async (t) => {
  const env = process.env as Record<string, string | undefined>;
  const items = { NEXT_PUBLIC_SUPABASE_URL: "https://calendar.example.test", NEXT_PUBLIC_SUPABASE_ANON_KEY: "fixture-calendar" };
  const previous = Object.fromEntries(Object.keys(items).map((key) => [key, env[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
  });
  Object.assign(env, items);
  const date = "2027-03-01";
  const productId = "b1000000-0000-0000-0000-000000000002";
  const fetchMock = t.mock.method(globalThis, "fetch", async (url: string | URL, options?: RequestInit) => {
    assert.equal(new URL(url).pathname, "/rest/v1/rpc/fleet_product_calendar");
    assert.equal(JSON.parse(String(options?.body)).p_product, productId);
    return Response.json([{ service_date: date, available_units: 0, needs_confirmation: true }]);
  });
  const request = (id: string) => new Request("https://example.test/api/schedule/availability?" +
    new URLSearchParams({ productId: id, start: date, end: date }));
  const result = await getAvailability(request(productId));
  assert.equal(result.status, 200);
  assert.deepEqual((await result.json()).data, [{
    date, isAvailable: true, needsConfirmation: true, bookedUnits: 0, maxUnits: 0,
  }]);
  assert.equal((await getAvailability(request("not-an-id"))).status, 400);
  assert.equal(fetchMock.mock.callCount(), 1);
});
