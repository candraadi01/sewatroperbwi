import nodemailer, { type SendMailOptions } from "nodemailer";
import { safeRedirectPath } from "@/lib/security/redirect";
import { renderTransactionalEmail } from "./transactional-email-template";

export interface QueuedEmail {
  id: string;
  attempts: number;
  email: string;
  subject: string;
  body: string;
  target_path: string;
}

const wibDeadline = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Jakarta",
});

export function dpBalanceEmailNote(input: {
  paidAmount: number;
  totalAmount: number;
  deadline?: string | null;
}): string | null {
  const remaining = input.totalAmount - input.paidAmount;
  if (!Number.isSafeInteger(remaining) || remaining <= 0 || !Number.isSafeInteger(input.paidAmount) || input.paidAmount <= 0) return null;
  const deadline = input.deadline ? new Date(input.deadline) : null;
  const due = deadline && !Number.isNaN(deadline.getTime())
    ? ` Tenggat pelunasan: ${wibDeadline.format(deadline)} WIB.`
    : "";
  return `Sisa tagihan setelah DP: Rp ${remaining.toLocaleString("id-ID")}.${due} Lihat halaman pesanan untuk status terbaru.`;
}

type EmailConfig = { origin: string; fromAddress: string; fromName: string };
type Delivery = { status: "sent" } | { status: "retry" | "failed" | "review"; code: string };

export function emailSiteOrigin(value?: string): string | null {
  try {
    const url = new URL(value ?? "");
    return url.protocol === "https:" && !url.username && !url.password ? url.origin : null;
  } catch {
    return null;
  }
}

export function createGmailTransport(user: string, pass: string) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
    tls: { rejectUnauthorized: true },
    connectionTimeout: 7500,
    greetingTimeout: 7500,
    socketTimeout: 10000,
  });
}

export async function sendTransactionalEmail(
  job: QueuedEmail,
  config: EmailConfig,
  send: (message: SendMailOptions) => Promise<{ accepted: unknown[] }>,
): Promise<Delivery> {
  const link = config.origin + safeRedirectPath(job.target_path);
  try {
    const result = await send({
      from: { name: config.fromName, address: config.fromAddress },
      to: { name: "", address: job.email },
      subject: job.subject,
      messageId: `<trooper-email-${job.id}@${new URL(config.origin).hostname}>`,
      ...renderTransactionalEmail(job, link),
    });
    return result.accepted.length ? { status: "sent" } : { status: "review", code: "smtp_result_unknown" };
  } catch (error) {
    const failure = error as { responseCode?: number; code?: string; command?: string } | null;
    const response = failure?.responseCode;
    if (response && response >= 400 && response < 600) {
      return { status: response < 500 ? "retry" : "failed", code: `smtp_${response}` };
    }
    if (failure?.code === "EAUTH" || failure?.code === "EENVELOPE" || failure?.code === "ETLS") {
      return { status: "failed", code: "smtp_configuration_or_recipient" };
    }
    if (["CONN", "EHLO", "HELO", "STARTTLS", "AUTH", "MAIL FROM", "RCPT TO"].includes(failure?.command ?? "")) {
      return { status: "retry", code: "smtp_connection_interrupted" };
    }
    return { status: "review", code: "smtp_result_unknown" };
  }
}
