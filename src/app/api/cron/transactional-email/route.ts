import { timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { getMidtransCheckoutEnvironment } from "@/lib/midtrans/mode";
import { createGmailTransport, dpBalanceEmailNote, emailSiteOrigin, sendTransactionalEmail, type QueuedEmail } from "@/lib/services/transactional-email";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET(request: Request) {
  const secret = process.env.EMAIL_CRON_SECRET;
  const supplied = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from("Bearer " + secret);
  if (!secret || secret.length < 32 || supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.TRANSACTIONAL_EMAIL_PAUSED === "true") {
    return NextResponse.json({ paused: true });
  }

  const fromAddress = process.env.GMAIL_SMTP_USER?.trim();
  const password = process.env.GMAIL_SMTP_APP_PASSWORD?.replace(/\s/g, "");
  const fromName = process.env.TRANSACTIONAL_EMAIL_FROM_NAME?.trim() || "Sewa Trooper Banyuwangi";
  // Read the URL at request time so Next.js does not freeze it into the server bundle.
  const runtimeEnv = process.env;
  const productionDomain = runtimeEnv.VERCEL_ENV === "production" && runtimeEnv.VERCEL_PROJECT_PRODUCTION_URL;
  const canonicalOrigin = "https://sewatroperbwi.vercel.app";
  const origin = emailSiteOrigin(runtimeEnv.NEXT_PUBLIC_SITE_URL)
    ?? (productionDomain ? emailSiteOrigin("https://" + productionDomain) : null)
    ?? (emailSiteOrigin(request.url) === canonicalOrigin ? canonicalOrigin : null);
  if (!fromAddress || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress) || !password || !origin) {
    console.warn("[transactional-email] incomplete runtime configuration", {
      senderValid: Boolean(fromAddress && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(fromAddress)),
      passwordSet: Boolean(password),
      originValid: Boolean(origin),
    });
    return NextResponse.json({ error: "Email delivery is not configured" }, { status: 503 });
  }

  const config = { fromAddress, password, fromName, origin };
  if (request.headers.get("x-trooper-dispatch") === "background") {
    after(async () => { await processEmailQueue(config); });
    return NextResponse.json({ accepted: true }, { status: 202 });
  }

  return processEmailQueue(config);
}

async function processEmailQueue({ fromAddress, password, fromName, origin }: {
  fromAddress: string;
  password: string;
  fromName: string;
  origin: string;
}) {
  try {
    const db = await createAdminClient();
    const { data, error } = await db.rpc("claim_transactional_emails");
    if (error) throw new Error("claim_failed");

    const jobs = data as QueuedEmail[];
    const eventKeys = new Map<string, { event_key: string; setting_key: string }>();
    if (jobs.length) {
      const paymentEvents = await db.from("transactional_email_outbox").select("id,event_key,setting_key")
        .in("id", jobs.map(job => job.id)).in("setting_key", ["buyer_payment", "admin_payment"]);
      if (paymentEvents.error) throw new Error("payment_email_lookup_failed");
      for (const row of paymentEvents.data) eventKeys.set(row.id, row);
    }

    const transport = createGmailTransport(fromAddress, password);
    const results = await Promise.all(jobs.map(async (job) => {
      let email = job;
      const paymentEvent = eventKeys.get(job.id);
      if (paymentEvent) {
        const payment = /^booking:([0-9a-f-]{36}):paid:([0-9]{1,10})$/i.exec(paymentEvent.event_key);
        if (!payment) return "unrecorded";
        const [, bookingId, balanceAfter] = payment;
        const ledger = await db.from("payment_ledger")
          .select("payment_attempts(snap_redirect_url)")
          .eq("booking_id", bookingId).eq("entry_type", "payment")
          .eq("balance_after", Number(balanceAfter)).maybeSingle();
        if (ledger.error || !ledger.data) return "unrecorded";
        const attempt = ledger.data.payment_attempts as { snap_redirect_url?: string } | null | undefined;
        const mode = getMidtransCheckoutEnvironment(attempt?.snap_redirect_url);
        if (paymentEvent.setting_key === "buyer_payment") {
          const booking = await db.from("bookings")
            .select("total_amount,balance_payment_expires_at,service_date,start_time,terms_snapshot")
            .eq("id", bookingId).maybeSingle();
          if (booking.error || !booking.data) return "unrecorded";
          const record = booking.data;
          const rawHours = (record.terms_snapshot as { balance_deadline_hours?: unknown } | null)?.balance_deadline_hours;
          const hours = typeof rawHours === "number" ? rawHours : NaN;
          const tripStart = Date.parse(`${record.service_date}T${record.start_time}+07:00`);
          const derivedDeadline = Number.isInteger(hours) && hours >= 0 && Number.isFinite(tripStart)
            ? new Date(tripStart - hours * 3600000).toISOString() : null;
          const note = dpBalanceEmailNote({
            paidAmount: Number(balanceAfter),
            totalAmount: Number(record.total_amount),
            deadline: record.balance_payment_expires_at ?? derivedDeadline,
          });
          if (note) email = { ...email, body: email.body + "\n\n" + note };
        }
        if (mode === "sandbox") email = {
          ...email,
          subject: "[SIMULASI] " + email.subject,
          body: email.body + "\n\nIni simulasi pembayaran Midtrans Sandbox. Tidak ada dana nyata yang diterima.",
        };
        else if (mode === "unknown") email = {
          ...email,
          body: email.body + "\n\nMode pembayaran belum dapat diverifikasi. Periksa rincian transaksi di portal.",
        };
      }
      const { data: startedAt, error: startError } = await db.rpc("start_transactional_email", {
        p_id: job.id,
        p_attempts: job.attempts,
      });
      if (startError) return "unrecorded";
      if (typeof startedAt !== "string") return "skipped";

      const delivery = await sendTransactionalEmail(email, { fromAddress, fromName, origin }, (message) => transport.sendMail(message));
      const now = new Date().toISOString();
      let status: "sent" | "retry" | "failed" | "review" = delivery.status;
      let update;
      if (delivery.status === "sent") {
        update = { sent_at: now, last_error: null };
      } else if (delivery.status === "review") {
        update = { needs_review_at: now, last_error: delivery.code };
      } else if (delivery.status === "retry" && job.attempts < 6) {
        const retryDelay = 2 ** (job.attempts - 1) * 60_000;
        update = { started_at: null, available_at: new Date(Date.now() + retryDelay).toISOString(), last_error: delivery.code };
      } else {
        status = "failed";
        update = { failed_at: now, last_error: delivery.code };
      }
      const { data: saved, error: updateError } = await db.from("transactional_email_outbox").update(update)
        .eq("id", job.id).eq("attempts", job.attempts).eq("started_at", startedAt)
        .is("sent_at", null).is("failed_at", null).is("needs_review_at", null).select("id").maybeSingle();
      return updateError || !saved ? "unrecorded" : status;
    }));

    const summary = { sent: 0, retry: 0, failed: 0, review: 0, unrecorded: 0, skipped: 0 };
    for (const status of results) summary[status]++;
    if (summary.retry || summary.failed || summary.review || summary.unrecorded) {
      console.warn("[transactional-email] delivery issues", summary);
    }
    return NextResponse.json(summary, { status: summary.unrecorded ? 503 : 200 });
  } catch {
    console.error("[transactional-email] could not process outbox");
    return NextResponse.json({ error: "Email queue unavailable" }, { status: 503 });
  }
}
