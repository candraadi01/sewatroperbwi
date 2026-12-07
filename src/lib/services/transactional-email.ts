import nodemailer, { type SendMailOptions } from "nodemailer";
import { safeRedirectPath } from "@/lib/security/redirect";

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

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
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
      text: `${job.subject}\n\n${job.body}\n\nBuka portal Sewa Trooper Banyuwangi: ${link}`,
      html: `<div lang="id" style="background:#f3f4f4;padding:24px 12px;font-family:Arial,sans-serif;color:#172126">
        <div style="max-width:540px;margin:auto;background:#fff;border:1px solid #dfe3e5;border-radius:16px;overflow:hidden">
          <div style="padding:18px 24px;background:#181d20;color:#f9c34d;font-weight:bold">Sewa Trooper Banyuwangi</div>
          <div style="padding:24px">
            <h1 style="font-size:23px;line-height:1.3;margin:0 0 12px">${escapeHtml(job.subject)}</h1>
            <p style="font-size:16px;line-height:1.6;margin:0 0 22px">${escapeHtml(job.body)}</p>
            <a style="display:inline-block;background:#f9c34d;color:#181d20;padding:12px 16px;border-radius:8px;font-weight:bold;text-decoration:none" href="${escapeHtml(link)}">Buka portal</a>
          </div>
        </div>
      </div>`,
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
