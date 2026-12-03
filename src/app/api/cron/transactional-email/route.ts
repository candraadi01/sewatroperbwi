import { timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { createGmailTransport, emailSiteOrigin, sendTransactionalEmail, type QueuedEmail } from "@/lib/services/transactional-email";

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

    const transport = createGmailTransport(fromAddress, password);
    const results = await Promise.all((data as QueuedEmail[]).map(async (job) => {
      const startedAt = new Date().toISOString();
      const { data: started, error: startError } = await db.from("transactional_email_outbox")
        .update({ started_at: startedAt })
        .eq("id", job.id).eq("attempts", job.attempts).gt("available_at", startedAt)
        .is("started_at", null).is("sent_at", null).is("failed_at", null).is("needs_review_at", null)
        .select("id").maybeSingle();
      if (startError) return "unrecorded";
      if (!started) return "skipped";

      const delivery = await sendTransactionalEmail(job, { fromAddress, fromName, origin }, (message) => transport.sendMail(message));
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