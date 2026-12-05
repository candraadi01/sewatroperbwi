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
  pending_review: "Perlu ditinjau",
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
  const q: Record<string, string | undefined> = {
    ...query,
    q: typeof query.q === "string" ? query.q.trim().slice(0, 100) : "",
    status: typeof query.status === "string" ? query.status : undefined,
  };
  const db = await createClient();
  const [bookings, fleetResult] = await Promise.all([
    getAllBookings(), db.from("fleet_vehicles").select("id,published").not("published","is",null),
  ]);
  const fleet = fleetResult.data ?? [];
  const ids = bookings.map(booking => booking.database_id);
  const [cancellations, attempts] = ids.length ? await Promise.all([
    db.from("booking_cancellation_requests").select("booking_id,status,reason,admin_note").in("booking_id",ids),
    db.from("payment_attempts").select("id,booking_id,purpose,paid_amount,snap_redirect_url").in("booking_id",ids).in("status",["captured","settlement"]),
  ]) : [{ data: [] },{ data: [] }];
  const { data: lateData } = ids.length ? await db.rpc("get_booking_late_payment_reviews", { p_ids: ids }) : { data: [] };
  const latePayments = Array.isArray(lateData) ? lateData as { booking_id: string; order_id: string; expected_amount: number }[] : [];
  const assignmentResult = bookings.length ? await db.from("fleet_booking_units").select("booking_id,vehicle_id,owner_base_price")
    .in("booking_id", bookings.map(booking => booking.database_id)) : { data: [] };
  const rows = bookings.filter(
    (b) =>
      (!q.status || b.booking_status === q.status) &&
      (!q.q ||
        `${b.id} ${b.contact_name} ${b.contact_phone} ${b.product_name}`
          .toLowerCase()
          .includes(q.q.toLowerCase())),
  );

  return (
    <div className="space-y-6 font-sans">
      {(q.cancel || q.refund) && <p role="status" className="rounded-xl border p-3 text-sm">{(q.cancel ?? q.refund)==="saved"?"Perubahan tersimpan.":"Perubahan ditolak. Periksa status dan nominal."}</p>}
            {q.deadline && <p role="status" className="rounded-xl border p-3 text-sm">{q.deadline === "saved" ? "Tenggat pelunasan diperbarui." : "Tenggat belum dapat diperbarui. Periksa status tagihan Midtrans."}</p>}
      {q.fleet && <p role="status" className="rounded-xl border p-3 text-sm">{q.fleet === "saved" ? "Armada atau jadwal diperbarui." : "Perubahan ditolak. Periksa kapasitas, jadwal, dan harga dasar."}</p>}
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Transaksi &amp; pesanan</h1>
        <p className="text-sm text-slate-600 dark:text-neutral-400">{rows.length} dari {bookings.length} pesanan</p>
      </header>

      <form action="/admin/pesanan" className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-2xl border border-slate-200 bg-white p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] dark:border-neutral-800 dark:bg-neutral-900">
        <input type="search" name="q" defaultValue={q.q} maxLength={100}
          aria-label="Cari pesanan" placeholder="Kode, nama, paket, atau nomor HP"
          className="col-span-2 min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm sm:col-span-1 dark:border-neutral-700 dark:bg-neutral-800" />
        <select name="status" defaultValue={q.status || ""} aria-label="Status pesanan"
          className="min-h-11 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2 text-sm dark:border-neutral-700 dark:bg-neutral-800">
          <option value="">Semua status</option>
          {Object.entries(bookingStatus).map(([value, label]) => (
            <option key={value} value={value}>{orderStatusLabels[value] ?? label}</option>
          ))}
        </select>
        <button type="submit" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-4 text-sm font-bold text-white hover:bg-[#23566c]">
          <Search size={16} aria-hidden="true" /> Cari
        </button>
        {(q.q || q.status) && <Link href="/admin/pesanan" className="col-span-full inline-flex min-h-9 items-center justify-self-start px-1 text-sm font-semibold text-[#2c6881] dark:text-sky-300">Hapus filter</Link>}
      </form>

      <div className="space-y-3">
        {rows.map((b) => {
          const status = b.booking_status;
          const phoneDigits = b.contact_phone.replace(/\D/g, "");
          const whatsapp = phoneDigits.startsWith("0") ? "62" + phoneDigits.slice(1) : phoneDigits;
          const cancellation = cancellations.data?.find((item) => item.booking_id === b.database_id);
          const pendingCancellation = cancellation?.status === "pending";
          const needsReview = status === "pending_review" || status === "refund_pending" || pendingCancellation ||
            latePayments.some((item) => item.booking_id === b.database_id);

          return (
            <details key={b.id} open={Boolean(q.q === b.id || needsReview)}
              className="group/order rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
              <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-2xl px-3 py-3.5 sm:px-5 [&::-webkit-details-marker]:hidden">
                <div className="min-w-0 space-y-1">
                  <h2 className="text-sm font-extrabold wrap-break-word sm:text-base">{b.product_name}</h2>
                  <p className="text-xs wrap-break-word text-slate-600 dark:text-neutral-400">{b.contact_name} · {b.id}</p>
                  <p className="flex items-center gap-1 text-xs text-slate-600 dark:text-neutral-400">
                    <Calendar size={13} aria-hidden="true" /> {formatIndonesianDate(b.service_date)}
                    {b.start_time && " · " + b.start_time.slice(0, 5) + " WIB"}
                  </p>
                </div>
                <div className="flex items-start gap-1.5 sm:gap-3">
                  <div className="flex flex-col items-end gap-1.5 text-right">
                    <span className={needsReview ? "rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900" : "rounded-lg bg-slate-100 px-2 py-1 text-[11px] font-bold text-slate-700 dark:bg-neutral-800 dark:text-neutral-200"}>
                      {pendingCancellation ? "Pembatalan diajukan" : orderStatusLabels[status] ?? bookingStatus[status] ?? status}
                    </span>
                    <strong className="text-sm tabular-nums">{formatIDR(b.total_amount)}</strong>
                  </div>
                  <ChevronDown size={16} aria-hidden="true" className="mt-1 shrink-0 group-open/order:rotate-180" />
                </div>
              </summary>

              <div className="grid min-w-0 gap-4 border-t border-slate-200 p-3 text-sm sm:p-5 xl:grid-cols-2 dark:border-neutral-800">
                <dl className="grid min-w-0 content-start gap-2">
                  <div><dt className="text-xs font-bold text-slate-600 dark:text-neutral-400">Armada</dt><dd>{b.num_units} Jeep · {b.num_passengers} peserta{b.preferred_color && " · " + getFleetColorDisplay(b.preferred_color).label}</dd></div>
                  <div>
                    <dt className="text-xs font-bold text-slate-600 dark:text-neutral-400">Titik jemput</dt>
                    <dd className="flex items-start gap-1"><MapPin size={14} aria-hidden="true" className="mt-1 shrink-0" /> <span className="min-w-0 wrap-break-word">{b.pickup_address || "Belum diisi"}</span></dd>
                    {b.notes && <dd className="wrap-break-word text-xs text-slate-600 dark:text-neutral-400">{b.notes}</dd>}
                  </div>
                  <div>
                    <dt className="text-xs font-bold text-slate-600 dark:text-neutral-400">Kontak</dt>
                    {b.contact_phone && <dd><a href={`https://wa.me/${whatsapp}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 font-semibold text-[#2c6881] dark:text-sky-300"><Phone size={13} aria-hidden="true" /> {b.contact_phone}</a></dd>}
                    {b.contact_email && <dd className="wrap-break-word">{b.contact_email}</dd>}
                  </div>
                  <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2.5 dark:bg-neutral-800">
                    <div><dt className="text-xs">Terverifikasi</dt><dd className="font-bold">{formatIDR(b.amount_paid)}</dd></div>
                    <div><dt className="text-xs">Sisa tagihan</dt><dd className="font-bold">{formatIDR(b.remaining_amount)}</dd></div>
                  </div>
                </dl>

                <div className="min-w-0 space-y-2.5">
                  {status === "cancelled_by_buyer" && cancellation && <p className="wrap-break-word"><strong>Alasan pembatalan:</strong> {cancellation.reason}</p>}
                  {latePayments.filter((payment) => payment.booking_id === b.database_id).map((payment) =>
                    <div key={payment.order_id} className="rounded-xl border border-amber-500 p-3 text-sm">
                      <strong>Pembayaran lewat tenggat</strong>
                      <p className="break-all">{payment.order_id} · {formatIDR(payment.expected_amount)}</p>
                      <p>Cocokkan status transaksi di Midtrans sebelum melanjutkan. Saldo belum dikreditkan.</p>
                    </div>
                  )}
                  {cancellations.data?.filter(item=>item.booking_id===b.database_id && item.status==="pending").map(item =>
                    <form action={handleBookingCancellation} key={item.booking_id} className="space-y-2 rounded-xl border p-3 text-sm">
                      <input type="hidden" name="id" value={b.database_id} /><input type="hidden" name="code" value={b.id} />
                      <p><strong>Pengajuan pembatalan</strong><br />{item.reason}</p>
                      <label className="block">Catatan peninjauan<textarea className="w-full rounded border p-2" name="reason" maxLength={1000} required /></label>
                      <div className="flex flex-wrap gap-2"><button className="min-h-11 rounded border px-3" name="operation" value="approve">Setujui pembatalan</button>
                        <button className="min-h-11 rounded border px-3" name="operation" value="reject">Tolak</button></div>
                    </form>)}
                  {!midtransIsLive() && ["refund_pending","cancelled_by_admin","cancelled_by_buyer"].includes(b.booking_status) && attempts.data?.filter(item=>item.booking_id===b.database_id && getMidtransCheckoutEnvironment(item.snap_redirect_url)==="sandbox").map(item =>
                    <details className="rounded-xl border p-3 text-sm" key={item.id}>
                      <summary className="cursor-pointer font-semibold">Refund simulasi &middot; {item.purpose}</summary>
                      <form action={handleSandboxRefund} className="mt-2 grid gap-2">
                        <input type="hidden" name="attempt" value={item.id} /><input type="hidden" name="key" value={randomUUID()} />
                        <label>Nominal refund (Rp)<input className="block w-full rounded border p-2" type="number" name="amount" min={1} max={item.paid_amount} required /></label>
                        <label>Alasan<textarea className="block w-full rounded border p-2" name="reason" maxLength={1000} required /></label>
                        <label><input type="checkbox" name="close" value="yes" /> Tutup peninjauan refund booking</label>
                        <button className="min-h-11 rounded border px-3 font-semibold">Catat refund Sandbox</button>
                      </form>
                    </details>)}
                  {b.amount_paid > 0 && b.remaining_amount > 0 &&
                    ["payment_received","confirmed","in_progress","completed"].includes(b.booking_status) && (
                    <details className="rounded-xl border p-3 text-sm">
                      <summary className="cursor-pointer font-semibold">Tenggat pelunasan</summary>
                      <form className="mt-3 grid gap-2" action={extendBalanceDeadline}>
                        <input type="hidden" name="id" value={b.database_id} />
                        <label>Tanggal<input className="block w-full rounded border p-2" name="date" type="date" required /></label>
                        <label>Jam WIB<input className="block w-full rounded border p-2" name="time" type="time" required /></label>
                        <label>Alasan<input className="block w-full rounded border p-2" name="reason" maxLength={500} required /></label>
                        <button className="min-h-11 rounded border px-3">Perbarui tenggat</button>
                      </form>
                    </details>
                  )}
                  <OrderActions
                    id={b.database_id}
                    status={b.booking_status}
                    key={b.booking_status}
                  />
                  {["pending_review","approved","pending_payment","payment_received","confirmed"].includes(b.booking_status) && (
                    <details className="rounded-xl border border-slate-300 p-3 text-sm">
                      <summary className="cursor-pointer font-semibold">Armada dan perubahan jadwal</summary>
                      {(() => {
                        const units = assignmentResult.data?.filter((unit) => unit.booking_id === b.database_id) ?? [];
                        if (units.length !== b.num_units) return null;
                        const cost = units.reduce((sum, unit) => sum + unit.owner_base_price, 0);
                        return <p className="mt-2">Harga dasar Owner {formatIDR(cost)}. Margin kotor {formatIDR(b.total_amount - cost)}.</p>;
                      })()}
                      <form action={updateAssignedFleet} className="mt-3 space-y-2">
                        <input type="hidden" name="id" value={b.database_id} />
                        <p>Pilih {b.num_units} unit untuk {b.num_passengers} peserta.</p>
                        <div className="max-h-40 overflow-y-auto">
                          {fleet.map(unit => <label className="flex min-h-8 items-center gap-2" key={unit.id}>
                            <input type="checkbox" name="vehicle" value={unit.id} defaultChecked={assignmentResult.data?.some(a => a.booking_id === b.database_id && a.vehicle_id === unit.id)} />
                            {unit.published.name} &middot; {unit.published.seats} peserta
                          </label>)}
                        </div>
                        {fleet.length > 0 && <button className="min-h-11 rounded-lg border px-3 font-semibold" name="operation" value="assign">Tetapkan unit</button>}
                      </form>
                      {assignmentResult.data?.some(a => a.booking_id === b.database_id) && (
                        <form action={updateAssignedFleet} className="mt-3 grid gap-2 border-t pt-3">
                          <input type="hidden" name="id" value={b.database_id} />
                          <label>Tanggal baru<input className="block min-h-11 w-full rounded-lg border px-2" type="date" name="date" defaultValue={b.service_date} required /></label>
                          <label>Jam WIB<input className="block min-h-11 w-full rounded-lg border px-2" type="time" name="time" defaultValue={b.start_time?.slice(0,5)} required /></label>
                          <label>Alasan perubahan<input className="block min-h-11 w-full rounded-lg border px-2" name="reason" maxLength={500} required /></label>
                          <button className="min-h-11 rounded-lg bg-amber-400 px-3 font-semibold text-slate-950" name="operation" value="reschedule">Pindahkan jadwal</button>
                        </form>
                      )}
                    </details>
                  )}
                </div>
              </div>
            </details>
          );
        })}

        {!rows.length && <p className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-600 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-400">Tidak ada pesanan yang cocok.</p>}
      </div>
    </div>
  );
}
