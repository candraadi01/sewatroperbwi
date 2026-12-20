import type { QueuedEmail } from "./transactional-email";

function escapeHtml(value: string) {
  const entities: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

const statuses = [
  { prefix: "Tawaran alternatif", label: "Tawaran jadwal", tone: "warning" },
  { prefix: "Pengajuan baru", label: "Perlu ditinjau", tone: "warning" },
  { prefix: "Pengajuan diterima", label: "Menunggu peninjauan", tone: "info" },
  { prefix: "Pesanan disetujui", label: "Disetujui", tone: "success" },
  { prefix: "Pengajuan tidak disetujui", label: "Tidak disetujui", tone: "danger" },
  { prefix: "DP diterima", label: "Uang muka", tone: "success" },
  { prefix: "Pembayaran lunas", label: "Lunas", tone: "success" },
  { prefix: "Pengingat tenggat", label: "Pengingat pembayaran", tone: "warning" },
  { prefix: "Pengingat perjalanan", label: "Pengingat perjalanan", tone: "info" },
  { prefix: "Jadwal perjalanan berubah", label: "Perubahan jadwal", tone: "warning" },
  { prefix: "Booking dibatalkan", label: "Dibatalkan", tone: "danger" },
  { prefix: "Permohonan pencairan baru", label: "Perlu ditinjau", tone: "warning" },
  { prefix: "Pencairan dana disetujui", label: "Disetujui", tone: "success" },
  { prefix: "Pencairan dana tidak disetujui", label: "Tidak disetujui", tone: "danger" },
  { prefix: "Dana pencairan telah ditransfer", label: "Dana ditransfer", tone: "success" },
] as const;

const tones = {
  success: { background: "#e7f5ed", color: "#17613c" },
  warning: { background: "#fff3d6", color: "#805006" },
  danger: { background: "#fce9e9", color: "#962c2c" },
  info: { background: "#e5eff3", color: "#245c70" },
};

export function renderTransactionalEmail(job: QueuedEmail, link: string) {
  const path = new URL(link).pathname;
  const audience = path.startsWith("/admin/")
    ? { label: "Portal Admin", greeting: "Halo Tim Admin,", action: path === "/admin/penarikan" ? "Tinjau pencairan" : "Kelola pesanan" }
    : path.startsWith("/owner/")
      ? { label: "Portal Mitra", greeting: "Halo Mitra Trooper,", action: "Lihat pencairan dana" }
      : path.startsWith("/pesanan/") || path.startsWith("/buyer/")
        ? { label: "Layanan Pelanggan", greeting: "Halo Pelanggan Trooper,", action: "Lihat pesanan saya" }
        : { label: "Pemberitahuan", greeting: "Halo,", action: "Buka website" };
  const trial = job.subject.startsWith("[Uji coba]");
  const subject = job.subject.replace(/^\[Uji coba\]\s*/, "");
  const status = statuses.find(({ prefix }) => subject === prefix || subject.startsWith(prefix + " "));
  const tone = tones[trial ? "warning" : status?.tone ?? "info"];
  const label = trial ? "Transaksi uji coba" : status?.label ?? "Pembaruan informasi";
  const paragraphs = job.body.split(/\r?\n\s*\r?\n/).map((paragraph) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.65;color:#344651">${escapeHtml(paragraph).replace(/\r?\n/g, "<br>")}</p>`,
  ).join("");
  const safeLink = escapeHtml(link);
  const html = `<!doctype html>
<html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(job.subject)}</title></head>
<body style="margin:0;padding:0;background:#f2f5f6;font-family:Arial,Helvetica,sans-serif;color:#192c36;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;mso-hide:all">${escapeHtml(job.subject)} — ${escapeHtml(job.body)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f2f5f6"><tr><td align="center" style="padding:24px 12px">
<!--[if mso]><table role="presentation" width="600" align="center"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;background:#ffffff;border:1px solid #dae3e7;border-radius:16px;border-collapse:separate;overflow:hidden">
<tr><td bgcolor="#192326" style="padding:26px 24px;border-top:5px solid #f7be40;border-radius:15px 15px 0 0">
  <p style="margin:0 0 6px;color:#f7be40;font-size:11px;letter-spacing:2px;font-weight:bold">JEEP TROOPER &bull; BANYUWANGI</p>
  <p style="margin:0;color:#ffffff;font-size:23px;font-weight:bold;line-height:1.3">Sewa Trooper Banyuwangi</p>
  <p style="margin:9px 0 0;color:#d0dadd;font-size:13px">${audience.label}</p>
</td></tr>
<tr><td style="padding:28px 24px 24px">
  <span style="display:inline-block;padding:7px 12px;border-radius:20px;background:${tone.background};color:${tone.color};font-size:12px;font-weight:bold">${label}</span>
  <h1 style="margin:16px 0 22px;font-size:26px;line-height:1.28;overflow-wrap:anywhere;color:#192c36">${escapeHtml(job.subject)}</h1>
  <p style="margin:0 0 12px;font-size:16px;font-weight:bold;color:#192c36">${audience.greeting}</p>
  ${paragraphs}
  <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin-top:24px"><tr><td align="center" bgcolor="#f7be40" style="border-radius:9px;mso-padding-alt:15px 20px"><a href="${safeLink}" style="display:block;padding:15px 20px;text-align:center;color:#192326;font-size:16px;font-weight:bold;text-decoration:none;border-radius:9px">${audience.action} &rarr;</a></td></tr></table>
  <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#536672">Jika tombol tidak terbuka, salin tautan berikut ke browser.<br><a href="${safeLink}" style="color:#245c70;overflow-wrap:anywhere;word-break:break-all">${safeLink}</a></p>
</td></tr>
<tr><td bgcolor="#f8fafb" style="border-top:1px solid #e1e8eb;padding:22px 24px;border-radius:0 0 15px 15px">
  <p style="margin:0 0 6px;font-size:14px;font-weight:bold;color:#263e49">Sewa Trooper Banyuwangi</p>
  <p style="margin:0;font-size:12px;line-height:1.6;color:#536672">Email ini dikirim otomatis terkait aktivitas akun Anda. Untuk bantuan, silakan hubungi tim kami melalui portal resmi.</p>
</td></tr></table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr></table></body></html>`;
  return { html, text: `${job.subject}\n\n${audience.greeting}\n\n${job.body}\n\n${audience.action} — Sewa Trooper Banyuwangi: ${link}` };
}
