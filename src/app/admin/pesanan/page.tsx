import { LocalizedText, LocalizedInput, LocalizedOption } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { getFleetColorDisplay } from "@/lib/fleet-color-options";
import { getAllBookings } from "@/lib/services/booking";
import { formatIDR } from "@/lib/utils/currency";
import { bookingStatus } from "@/lib/utils/booking-status";
import { OrderActions } from "@/components/admin/OrderActions";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/auth/helpers";
import { randomUUID } from "node:crypto";
import { getMidtransCheckoutEnvironment, midtransIsLive } from "@/lib/midtrans/mode";
import { extendBalanceDeadline, handleBookingCancellation, handleSandboxRefund, updateAssignedFleet } from "@/app/fleet-actions";
import { Calendar, ChevronDown, MapPin, Phone, Search } from "lucide-react";

const orderStatusLabels: Record<string, string> = {
  pending_review: "Pesanan baru",
  approved: "Disetujui · siap bayar",
  pending_payment: "Pembayaran tertunda",
  payment_received: "Pembayaran diterima",
  confirmed: "Terkonfirmasi",
  in_progress: "Berlangsung",
  completed: "Selesai",
  cancelled_by_buyer: "Dibatalkan Buyer",
};

function formatIndonesianDate(dateStr: string) {
  try {
    const d = new Date(dateStr + "T00:00:00");
    return d.toLocaleDateString("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

export default async function Orders({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireAdmin();
  const query = await searchParams;
  const requestedAt = new Date().getTime();
  const q: Record<string, string | undefined> = {
    ...query,
    q: typeof query.q === "string" ? query.q.trim().slice(0, 100) : "",
    status: typeof query.status === "string" ? query.status : undefined,
  };
  const db = await createClient();
  const bookings = await getAllBookings();
  const ids = bookings.map(booking => booking.database_id);
  const [cancellations, attempts] = ids.length ? await Promise.all([
    db.from("booking_cancellation_requests").select("booking_id,status,reason,admin_note").in("booking_id",ids),
    db.from("payment_attempts").select("id,booking_id,purpose,paid_amount,snap_redirect_url").in("booking_id",ids).in("status",["captured","settlement"]),
  ]) : [{ data: [] },{ data: [] }];
  const { data: lateData } = ids.length ? await db.rpc("get_booking_late_payment_reviews", { p_ids: ids }) : { data: [] };
  const latePayments = Array.isArray(lateData) ? lateData as { booking_id: string; order_id: string; expected_amount: number }[] : [];
  const assignmentResult = bookings.length ? await db.from("fleet_booking_units").select("booking_id,vehicle_id,owner_base_price")
    .in("booking_id", bookings.map(booking => booking.database_id)) : { data: [] };
  const { data: offers } = ids.length ? await db.from("booking_alternative_offers").select("booking_id,status,service_date,start_time,vehicle_names,expires_at,created_at").in("booking_id",ids).order("created_at",{ascending:false}) : {data:[]};
  const rows = bookings.filter(
    (b) =>
      (!q.status || b.booking_status === q.status) &&
      (!q.q ||
        `${b.id} ${b.contact_name} ${b.account_email} ${b.contact_email} ${b.contact_phone} ${b.product_name}`
          .toLowerCase()
          .includes(q.q.toLowerCase())),
  );

  return (
    <div className="space-y-6 font-sans">
      {(q.cancel || q.refund) && <p role="status" className="rounded-xl border p-3 text-sm"><LocalizedText text={(q.cancel ?? q.refund)==="saved"?"Perubahan tersimpan.":"Perubahan ditolak. Periksa status dan nominal."} /></p>}
            {q.deadline && <p role="status" className="rounded-xl border p-3 text-sm"><LocalizedText text={q.deadline === "saved" ? "Tenggat pelunasan diperbarui." : "Tenggat belum dapat diperbarui. Periksa status tagihan Midtrans."} /></p>}
      {q.fleet && <p role="status" className="rounded-xl border p-3 text-sm"><LocalizedText text={q.fleet === "saved" ? "Jadwal diperbarui." : "Perubahan jadwal ditolak. Periksa tanggal dan status pesanan."} /></p>}
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Transaksi &amp; pesanan</h1>
        <p className="text-sm text-slate-600 dark:text-neutral-400">{rows.length}{" "}<LocalizedText text={"dari"} />{" "}{bookings.length}{" "}<LocalizedText text={"pesanan"} /></p>
      </header>

      <form action="/admin/pesanan" className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] dark:border-neutral-800 dark:bg-neutral-900">
        <LocalizedInput type="search" name="q" defaultValue={q.q} maxLength={100}
          aria-label="Cari pesanan" placeholder="Nama, email, paket, atau kode"
          className="col-span-2 min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm sm:col-span-1 dark:border-neutral-700 dark:bg-neutral-800" />
        <select name="status" defaultValue={q.status || ""} aria-label="Status pesanan"
          className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-sm dark:border-neutral-700 dark:bg-neutral-800">
          <LocalizedOption value="" label={"Semua status"} />
          {Object.entries(bookingStatus).map(([value, label]) => (
            <option key={value} value={value}>{orderStatusLabels[value] ?? label}</option>
          ))}
        </select>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-4 text-sm font-bold text-white hover:bg-[#23566c]">
          <Search size={16} aria-hidden="true" />{" "}<LocalizedText text={"Cari"} />
        </button>
        {(q.q || q.status) && <Link href="/admin/pesanan" className="col-span-full inline-flex min-h-9 items-center justify-self-start px-1 text-sm font-semibold text-[#2c6881] dark:text-sky-300"><LocalizedText text={"Hapus filter"} /></Link>}
      </form>

      <div className="space-y-3">
        {rows.map((b) => {
          const status = b.booking_status;
          const phoneDigits = b.contact_phone.replace(/\D/g, "");
          const whatsapp = phoneDigits.startsWith("0") ? "62" + phoneDigits.slice(1) : phoneDigits;
          const cancellation = cancellations.data?.find((item) => item.booking_id === b.database_id);
          const pendingCancellation = cancellation?.status === "pending";
          const offer = offers?.find(o=>o.booking_id===b.database_id);
          const newOrder = status === "pending_review";
          const needsReview = newOrder || status === "refund_pending" || pendingCancellation ||
            latePayments.some((item) => item.booking_id === b.database_id);

          return (
            <details key={b.id} open={Boolean(q.q === b.id || needsReview)}
              className={`group/order rounded-2xl border bg-white shadow-xs dark:bg-neutral-900 ${newOrder ? "border-amber-300 dark:border-amber-700" : "border-slate-200 dark:border-neutral-800"}`}>
              <summary className={`grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-2xl px-3 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden ${newOrder ? "bg-amber-50 dark:bg-amber-950/40" : ""}`}>
                <div className="min-w-0 space-y-1">
                  <h2 className="text-sm font-extrabold wrap-break-word sm:text-base">{b.product_name}</h2>
                  <p className="text-xs wrap-break-word text-slate-600 dark:text-neutral-400">{b.contact_name}{b.account_email && <> · {b.account_email}</>}</p>
                  <p className="flex items-center gap-1 text-xs text-slate-600 dark:text-neutral-400">
                    <Calendar size={13} aria-hidden="true" /> {formatIndonesianDate(b.service_date)}
                    {b.start_time && " · " + b.start_time.slice(0, 5) + " WIB"}
                  </p>
                </div>
                <div className="flex items-start gap-1.5 sm:gap-3">
                  <div className="flex flex-col items-end gap-1.5 text-right">
                    <span className={needsReview ? "rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900" : "rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 dark:bg-neutral-800 dark:text-neutral-200"}>
                      {pendingCancellation ? "Pembatalan diajukan" : status === "payment_received" && b.amount_paid > 0
                        ? b.remaining_amount > 0 ? "DP diterima" : "Lunas"
                        : orderStatusLabels[status] ?? bookingStatus[status] ?? status}
                    </span>
                    <strong className="text-sm tabular-nums">{formatIDR(b.total_amount)}</strong>
                  </div>
                  <ChevronDown size={16} aria-hidden="true" className="mt-1 shrink-0 group-open/order:rotate-180" />
                </div>
              </summary>

              <div className="grid min-w-0 gap-4 border-t border-slate-200 p-3 text-sm sm:p-5 xl:grid-cols-2 dark:border-neutral-800">
                <dl className="grid min-w-0 content-start gap-2">
                  <div><dt className="text-xs font-bold text-slate-600 dark:text-neutral-400"><LocalizedText text={"Armada"} /></dt><dd>{b.num_units}{" "}<LocalizedText text={"Jeep ·"} />{" "}{b.num_passengers}{" "}<LocalizedText text={"peserta"} />{b.preferred_color && " · " + getFleetColorDisplay(b.preferred_color).label}</dd></div>
                  <div>
                    <dt className="text-xs font-bold text-slate-600 dark:text-neutral-400"><LocalizedText text={"Titik jemput"} /></dt>
                    <dd className="flex items-start gap-1"><MapPin size={14} aria-hidden="true" className="mt-1 shrink-0" /> <span className="min-w-0 wrap-break-word">{b.pickup_address || "Belum diisi"}</span></dd>
                    {b.notes && <dd className="wrap-break-word text-xs text-slate-600 dark:text-neutral-400">{b.notes}</dd>}
                  </div>
                  <div>
                    <dt className="text-xs font-bold text-slate-600 dark:text-neutral-400"><LocalizedText text={"Kontak"} /></dt>
                    {b.contact_phone && <dd><a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 font-semibold text-[#2c6881] dark:text-sky-300"><Phone size={13} aria-hidden="true" /> {b.contact_phone}</a></dd>}
                    {b.contact_email && <dd className="wrap-break-word">{b.contact_email}</dd>}
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 dark:bg-neutral-800">
                    <div><dt className="text-xs"><LocalizedText text={"Terverifikasi"} /></dt><dd className="font-bold">{formatIDR(b.amount_paid)}</dd></div>
                    <div><dt className="text-xs"><LocalizedText text={"Sisa tagihan"} /></dt><dd className="font-bold">{formatIDR(b.remaining_amount)}</dd></div>
                  </div>
                </dl>

                <div className="min-w-0 space-y-2.5">
                  {status === "cancelled_by_buyer" && cancellation && <p className="wrap-break-word"><strong><LocalizedText text={"Alasan pembatalan:"} /></strong> {cancellation.reason}</p>}
                  {latePayments.filter((payment) => payment.booking_id === b.database_id).map((payment) =>
                    <div key={payment.order_id} className="rounded-xl border border-amber-500 p-3 text-sm">
                      <strong><LocalizedText text={"Pembayaran lewat tenggat"} /></strong>
                      <p className="break-all">{payment.order_id} · {formatIDR(payment.expected_amount)}</p>
                      <p><LocalizedText text={"Cocokkan status transaksi di Midtrans sebelum melanjutkan. Saldo belum dikreditkan."} /></p>
                    </div>
                  )}
                  {cancellations.data?.filter(item=>item.booking_id===b.database_id && item.status==="pending").map(item =>
                    <form action={handleBookingCancellation} key={item.booking_id} className="space-y-2 rounded-xl border p-3 text-sm">
                      <input type="hidden" name="id" value={b.database_id} /><input type="hidden" name="code" value={b.id} />
                      <p><strong><LocalizedText text={"Pengajuan pembatalan"} /></strong><br />{item.reason}</p>
                      <label className="block"><LocalizedText text={"Catatan peninjauan"} /><textarea className="w-full rounded border p-2" name="reason" maxLength={1000} required /></label>
                      <div className="flex flex-wrap gap-2"><button className="min-h-11 rounded border px-3" name="operation" value="approve"><LocalizedText text={"Setujui pembatalan"} /></button>
                        <button className="min-h-11 rounded border px-3" name="operation" value="reject"><LocalizedText text={"Tolak"} /></button></div>
                    </form>)}
                  {!midtransIsLive() && ["refund_pending","cancelled_by_admin","cancelled_by_buyer"].includes(b.booking_status) && attempts.data?.filter(item=>item.booking_id===b.database_id && getMidtransCheckoutEnvironment(item.snap_redirect_url)==="sandbox").map(item =>
                    <details className="rounded-xl border p-3 text-sm" key={item.id}>
                      <summary className="cursor-pointer font-semibold">Refund uji coba &middot; {item.purpose}</summary>
                      <form action={handleSandboxRefund} className="mt-2 grid gap-2">
                        <input type="hidden" name="attempt" value={item.id} /><input type="hidden" name="key" value={randomUUID()} />
                        <label><LocalizedText text={"Nominal refund (Rp)"} /><input className="block w-full rounded border p-2" type="number" name="amount" min={1} max={item.paid_amount} required /></label>
                        <label><LocalizedText text={"Alasan"} /><textarea className="block w-full rounded border p-2" name="reason" maxLength={1000} required /></label>
                        <label><input type="checkbox" name="close" value="yes" />{" "}<LocalizedText text={"Tutup peninjauan refund booking"} /></label>
                        <button className="min-h-11 rounded border px-3 font-semibold"><LocalizedText text={"Catat refund uji coba"} /></button>
                      </form>
                    </details>)}
                  {b.amount_paid > 0 && b.remaining_amount > 0 &&
                    ["payment_received","confirmed","in_progress","completed"].includes(b.booking_status) && (
                    <details className="rounded-xl border p-3 text-sm">
                      <summary className="cursor-pointer font-semibold"><LocalizedText text={"Tenggat pelunasan"} /></summary>
                      <form className="mt-3 grid gap-2" action={extendBalanceDeadline}>
                        <input type="hidden" name="id" value={b.database_id} />
                        <label><LocalizedText text={"Tanggal"} /><input className="block w-full rounded border p-2" name="date" type="date" required /></label>
                        <label><LocalizedText text={"Jam WIB"} /><input className="block w-full rounded border p-2" name="time" type="time" required /></label>
                        <label><LocalizedText text={"Alasan"} /><input className="block w-full rounded border p-2" name="reason" maxLength={500} required /></label>
                        <button className="min-h-11 rounded border px-3"><LocalizedText text={"Perbarui tenggat"} /></button>
                      </form>
                    </details>
                  )}
                  {newOrder && offer && <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900"><strong><LocalizedText text={offer.status==="pending"?(Date.parse(offer.expires_at)>requestedAt?"Tawaran menunggu tanggapan":"Tawaran berakhir"):offer.status==="declined"?"Tawaran ditolak Buyer":"Tawaran sebelumnya"}/></strong><p>{offer.service_date} · {offer.start_time.slice(0,5)} WIB · {offer.vehicle_names.join(", ")}</p></div>}
                  <OrderActions
                    id={b.database_id}
                    status={b.booking_status} date={b.service_date} time={b.start_time || "08:00"} units={b.num_units} passengers={b.num_passengers}
                    key={b.booking_status}
                  />
                  {["pending_review","approved","pending_payment","payment_received","confirmed"].includes(b.booking_status) &&
                    assignmentResult.data?.some(a => a.booking_id === b.database_id) && (
                    <details className="rounded-xl border border-slate-300 p-3 text-sm">
                      <summary className="cursor-pointer font-semibold"><LocalizedText text={"Ubah jadwal"} /></summary>
                        <form action={updateAssignedFleet} className="mt-3 grid gap-2">
                          <input type="hidden" name="id" value={b.database_id} />
                          <label><LocalizedText text={"Tanggal baru"} /><input className="block min-h-11 w-full rounded-lg border px-2" type="date" name="date" defaultValue={b.service_date} required /></label>
                          <label><LocalizedText text={"Jam WIB"} /><input className="block min-h-11 w-full rounded-lg border px-2" type="time" name="time" defaultValue={b.start_time?.slice(0,5)} required /></label>
                          <label><LocalizedText text={"Alasan perubahan"} /><input className="block min-h-11 w-full rounded-lg border px-2" name="reason" maxLength={500} required /></label>
                          <button className="min-h-11 rounded-lg bg-amber-400 px-3 font-semibold text-slate-950" name="operation" value="reschedule"><LocalizedText text={"Pindahkan jadwal"} /></button>
                        </form>
                    </details>
                  )}
                </div>
              </div>
            </details>
          );
        })}

        {!rows.length && <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400"><LocalizedText text={"Tidak ada pesanan yang cocok."} /></p>}
      </div>
    </div>
  );
}
