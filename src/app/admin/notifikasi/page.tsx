import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { saveEmailSettings } from "./actions";

const categories = [
  { key: "buyer_booking", label: "Buyer · Pengajuan, persetujuan, dan penolakan" },
  { key: "buyer_payment_due", label: "Buyer ? Pengingat tenggat pembayaran" },
  { key: "buyer_trip_reminder", label: "Buyer ? Pengingat perjalanan H-1" },
  { key: "admin_trip_reminder", label: "Admin ? Pengingat perjalanan H-1" },
  { key: "buyer_trip_change", label: "Buyer ? Perubahan jadwal" },
  { key: "admin_trip_change", label: "Admin ? Perubahan jadwal" },
  { key: "buyer_trip_cancelled", label: "Buyer ? Pembatalan booking" },
  { key: "admin_trip_cancelled", label: "Admin ? Pembatalan booking" },
  { key: "buyer_payment", label: "Buyer · DP dan pembayaran lunas" },
  { key: "admin_booking", label: "Admin · Pengajuan booking baru" },
  { key: "admin_payment", label: "Admin · Pembayaran berhasil" },
  { key: "admin_payout", label: "Admin · Permohonan pencairan baru" },
  { key: "owner_payout", label: "Owner · Status pencairan dana" },
];

const statusDate = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta",
});

export default async function NotificationSettingsPage({
  searchParams,
}: { searchParams: Promise<{ status?: string }> }) {
  await requireAdmin();
  const { status } = await searchParams;
  const db = await createClient();
  const [settings, history, quota] = await Promise.all([
    db.from("email_notification_settings").select("setting_key,enabled"),
    db.from("transactional_email_outbox")
      .select("id,subject,recipient_role,created_at,started_at,sent_at,failed_at,needs_review_at,attempts,last_error")
      .order("created_at", { ascending: false }).limit(30),
    db.rpc("get_email_delivery_quota"),
  ]);
  const flags = new Map(settings.data?.map((row) => [row.setting_key, row.enabled]));

  const quotaUsage = quota.data as { used?: number; limit?: number } | null;
  const usedSlots = quotaUsage?.used;
  const slotLimit = quotaUsage?.limit;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <Link href="/admin/pengaturan" className="mb-3 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#245873]">
          <ArrowLeft size={16} aria-hidden="true" />{" "}<LocalizedText text={"Pengaturan"} />
        </Link>
        <h1 className="heading-1"><LocalizedText text={"Notifikasi email"} /></h1>
        <p className="mt-1 text-sm text-slate-600"><LocalizedText text={"Atur email otomatis dan pantau hasil pengirimannya."} /></p>
      </header>

      {status === "saved" && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><LocalizedText text={"Pengaturan tersimpan."} /></p>}
      {status === "error" && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800"><LocalizedText text={"Gagal menyimpan pengaturan. Muat ulang halaman dan coba lagi."} /></p>}

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-labelledby="email-quota-heading">
        <h2 id="email-quota-heading" className="text-lg font-bold text-slate-900"><LocalizedText text={"Kuota email 24 jam"} /></h2>
        {typeof usedSlots === "number" && typeof slotLimit === "number" ? (
          <div className="mt-2 space-y-2">
            <p className="text-sm font-semibold text-slate-900">{usedSlots}{" "}<LocalizedText text={"dari"} />{" "}{slotLimit}{" "}<LocalizedText text={"slot terpakai"} /></p>
            <progress aria-label="Slot email terpakai" className="block h-2 w-full accent-[#245873]" value={usedSlots} max={slotLimit} />
            <p className="text-sm text-slate-600"><LocalizedText text={"Slot mencakup email terkirim dan pengiriman yang sedang atau belum pasti diproses. Saat penuh, email tetap mengantre dan booking serta pembayaran diprioritaskan."} /></p>
          </div>
        ) : <p className="mt-2 text-sm text-slate-600"><LocalizedText text={"Penggunaan kuota belum dapat dimuat."} /></p>}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-labelledby="email-settings-heading">
        <h2 id="email-settings-heading" className="text-lg font-bold text-slate-900"><LocalizedText text={"Pengaturan pengiriman"} /></h2>
        {settings.error ? <p className="mt-3 text-sm text-slate-600"><LocalizedText text={"Pengaturan belum dapat dimuat. Pastikan migrasi notifikasi sudah diterapkan."} /></p> : (
          <form action={saveEmailSettings} className="mt-4 space-y-4">
            <label className="flex min-h-12 items-center gap-3 rounded-xl bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-900">
              <input type="checkbox" name="enabled" value="all" defaultChecked={flags.get("all")} className="size-5 shrink-0 accent-[#245873]" />
              <LocalizedText text={"Aktifkan pengiriman email"} />
            </label>
            <p className="text-sm text-slate-600"><LocalizedText text={"Saat dinonaktifkan, pengajuan baru tidak masuk antrean. Email yang sedang diproses dapat tetap terkirim."} /></p>
            <fieldset className="grid gap-x-4 divide-y divide-slate-100 sm:grid-cols-2 sm:divide-y-0">
              <legend className="mb-1 text-sm font-semibold text-slate-700"><LocalizedText text={"Jenis notifikasi"} /></legend>
              {categories.map(({ key, label }) => (
                <label key={key} className="flex min-h-11 items-center gap-3 py-2 text-sm text-slate-800">
                  <input type="checkbox" name="enabled" value={key} defaultChecked={flags.get(key)} className="size-5 shrink-0 accent-[#245873]" />
                  {label}
                </label>
              ))}
            </fieldset>
            <button type="submit" className="min-h-11 w-full cursor-pointer rounded-xl bg-[#245873] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1b465b] sm:w-auto">
              <LocalizedText text={"Simpan pengaturan"} />
            </button>
          </form>
        )}
      </section>

      <section className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-6" aria-labelledby="email-history-heading">
        <h2 id="email-history-heading" className="text-lg font-bold text-slate-900"><LocalizedText text={"Riwayat pengiriman"} /></h2>
        <p className="mt-1 text-sm text-slate-600"><LocalizedText text={"Menampilkan hingga 30 email terbaru. Periksa kotak Terkirim Gmail untuk status Perlu pemeriksaan."} /></p>
        {history.error && <p className="mt-4 text-sm text-slate-600"><LocalizedText text={"Riwayat belum dapat dimuat."} /></p>}
        {history.data?.length === 0 && <p className="mt-4 text-sm text-slate-600"><LocalizedText text={"Belum ada email dalam riwayat."} /></p>}
        <ul className="mt-3 divide-y divide-slate-200">
          {history.data?.map((email) => {
            const outcome = email.sent_at ? "Diterima SMTP" : email.needs_review_at ? "Perlu pemeriksaan"
              : email.failed_at ? (email.last_error === "notice_irrelevant" || email.last_error === "notice_superseded" ? "Dilewati" : "Gagal") : email.started_at ? "Sedang dikirim" : email.attempts ? "Menunggu percobaan ulang" : "Dalam antrean";
            return (
              <li key={email.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-semibold text-slate-900">{email.subject}</p>
                  <p className="text-xs text-slate-600">
                    <span className="capitalize">{email.recipient_role}</span> · {statusDate.format(new Date(email.created_at))}{" "}<LocalizedText text={"WIB ·"} />{" "}{email.attempts}{" "}<LocalizedText text={"percobaan"} />
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700" title={email.last_error ?? undefined}>{outcome}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}