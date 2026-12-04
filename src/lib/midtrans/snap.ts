import crypto from "node:crypto";
import { getMidtransCheckoutEnvironment, midtransIsLive } from "./mode";
export interface CreateSnapTransactionParams {
  orderId: string;
  bookingCode: string;
  grossAmount: number;
  expiresAt?: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  items: { id: string; price: number; quantity: number; name: string }[];
}
export function midtransConfigured() {
  return Boolean(
    process.env.MIDTRANS_SERVER_KEY &&
    !/placeholder|xxxxx|your-/.test(process.env.MIDTRANS_SERVER_KEY),
  );
}
export async function createSnapTransaction(
  p: CreateSnapTransactionParams,
): Promise<{ token: string; redirect_url: string }> {
  if (!midtransConfigured()) throw new Error("Pembayaran belum dikonfigurasi.");
  const site = new URL(process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000");
  if (
    (site.protocol !== "https:" && !(site.protocol === "http:" && site.hostname === "localhost")) ||
    site.username || site.password ||
    !/^TRP-\d{8}-[A-Z0-9]{10}$/.test(p.bookingCode)
  ) throw new Error("URL kembali dari pembayaran tidak valid.");
  const finishUrl = new URL("/pesanan/" + p.bookingCode, site).href;
  const live = midtransIsLive();
  const sandboxWebhook = !live && process.env.MIDTRANS_SANDBOX_WEBHOOK_URL?.trim();
  if (sandboxWebhook) {
    const webhook = new URL(sandboxWebhook);
    if (webhook.protocol !== "https:" || webhook.href !== new URL("/api/webhooks/midtrans", site).href)
      throw new Error("URL webhook Sandbox tidak valid.");
  }
  const remainingMinutes = p.expiresAt ? Math.floor((Date.parse(p.expiresAt)-Date.now())/60000) : null;
  if (remainingMinutes !== null && (!Number.isFinite(remainingMinutes) || remainingMinutes < 1)) throw new Error("Waktu tagihan berakhir.");
  const response = await fetch(
    `https://app.${live ? "" : "sandbox."}midtrans.com/snap/v1/transactions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(sandboxWebhook ? { "X-Override-Notification": sandboxWebhook } : {}),
        Authorization: `Basic ${Buffer.from(process.env.MIDTRANS_SERVER_KEY + ":").toString("base64")}`,
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: p.orderId,
          gross_amount: p.grossAmount,
        },
        customer_details: {
          first_name: p.customerName,
          email: p.customerEmail,
          phone: p.customerPhone,
        },
        item_details: p.items.map((i) => ({
          ...i,
          id: i.id.slice(0, 50),
          name: i.name.slice(0, 50),
        })),
        credit_card: { secure: true },
        ...(remainingMinutes === null ? {} : { expiry: { unit: "minute", duration: Math.min(remainingMinutes,10080) } }),
        callbacks: { finish: finishUrl },
        gopay: { enable_callback: true, callback_url: finishUrl },
      }),
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    },
  );
  if (!response.ok)
    throw new Error(
      "Gateway belum dapat membuat tagihan. Pesanan tetap tersimpan; jangan membuat pembayaran lain.",
    );
  const data = (await response.json()) as {
    token?: string;
    redirect_url?: string;
  };
  if (
    !data.token ||
    !data.redirect_url ||
    !isMidtransCheckoutForMode(data.redirect_url)
  )
    throw new Error("Respons gateway tidak valid.");
  return { token: data.token, redirect_url: data.redirect_url };
}
export function isMidtransPaymentUrl(value: string) {
  return getMidtransCheckoutEnvironment(value) !== "unknown";
}
export function isMidtransCheckoutForMode(value: string) {
  return getMidtransCheckoutEnvironment(value) === (midtransIsLive() ? "production" : "sandbox");
}

export function verifyMidtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  signatureKey: string,
) {
  const key = process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim();
  if (!key || /placeholder|xxxxx|your-/i.test(key) || !/^[a-f0-9]{128}$/i.test(signatureKey))
    return false;
  const expected = crypto
    .createHash("sha512")
    .update(orderId + statusCode + grossAmount + key)
    .digest();
  const received = Buffer.from(signatureKey, "hex");
  return (
    expected.length === received.length &&
    crypto.timingSafeEqual(expected, received)
  );
}

/** Fetch canonical provider state: notification signature does not bind transaction_status. */
export async function getMidtransStatus(orderId: string) {
  if (!midtransConfigured()) throw new Error("Gateway belum dikonfigurasi.");
  const live = midtransIsLive();
  const response = await fetch(
    `https://api.${live ? "" : "sandbox."}midtrans.com/v2/${encodeURIComponent(orderId)}/status`,
    {
      headers: {
        Accept: "application/json",
        Authorization: `Basic ${Buffer.from(process.env.MIDTRANS_SERVER_KEY + ":").toString("base64")}`,
      },
      signal: AbortSignal.timeout(10000),
      cache: "no-store",
    },
  );
  if (!response.ok) throw new Error("Status gateway belum dapat diverifikasi.");
  const raw: unknown = await response.json();
  const { notificationSchema } = await import("@/lib/validations/requests");
  const parsed = notificationSchema
    .omit({ signature_key: true })
    .safeParse(raw);
  if (!parsed.success || parsed.data.order_id !== orderId)
    throw new Error("Respons status gateway tidak valid.");
  return parsed.data;
}
