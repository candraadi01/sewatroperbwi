import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { handleBookingCancellation } from "@/app/fleet-actions";
import { createClient } from "@/lib/supabase/server";
import type { BookingRecord } from "@/lib/services/booking";

export async function BookingCancellation({ booking, requestedAt }: { booking: BookingRecord; requestedAt: number }) {
  const db = await createClient();
  const { data } = await db.from("booking_cancellation_requests").select("status,admin_note").eq("booking_id",booking.database_id).maybeSingle();
  if (booking.booking_status === "cancelled_by_buyer") return null;
  if (data && data.status !== "rejected") return <section className="rounded-xl border border-slate-200 bg-white p-4 text-sm"><h2 className="font-semibold"><LocalizedText text={"Pengajuan pembatalan"} /></h2>
    <p><LocalizedText text={data.status==="pending"?"Menunggu peninjauan Admin":data.status==="approved"?"Disetujui":"Ditolak"} /></p>
    {data.admin_note && <p>{data.admin_note}</p>}</section>;
  if (!["pending_review","approved","pending_payment","payment_received","confirmed"].includes(booking.booking_status) ||
    Date.parse(booking.service_date+"T"+booking.start_time+"+07:00") <= requestedAt) return null;
  const unpaid = booking.amount_paid === 0 && booking.booking_status !== "payment_received";
  return <details className="rounded-xl border border-slate-200 bg-white p-4 text-sm">
    <summary className="cursor-pointer py-1.5 font-semibold text-[#255b70]"><LocalizedText text={unpaid ? "Batalkan pesanan" : "Ajukan pembatalan"} /></summary>
    {data?.status === "rejected" && <p className="mt-2 text-sm"><LocalizedText text={"Pengajuan sebelumnya ditolak"} />{data.admin_note ? ": " + data.admin_note : "."}</p>}
    <p className="mt-2 text-slate-600"><LocalizedText text={unpaid ? "Pesanan yang belum dibayar dapat langsung dibatalkan." : "Admin akan meninjau pengajuan ini."} /></p>
    <form action={handleBookingCancellation} className="mt-3 space-y-2">
      <input type="hidden" name="id" value={booking.database_id} /><input type="hidden" name="code" value={booking.id} />
      <label className="block"><LocalizedText text={"Alasan pembatalan"} /><textarea className="mt-1 block w-full rounded-lg border border-slate-300 bg-slate-50 p-2" name="reason" maxLength={1000} required /></label>
      <button className="min-h-11 rounded-lg border border-slate-200 px-3 font-semibold text-[#255b70] hover:bg-slate-50" name="operation" value="request"><LocalizedText text={unpaid ? "Konfirmasi pembatalan" : "Kirim pengajuan"} /></button>
    </form>
  </details>;
}
