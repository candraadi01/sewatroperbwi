import { handleBookingCancellation } from "@/app/fleet-actions";
import { createClient } from "@/lib/supabase/server";
import type { BookingRecord } from "@/lib/services/booking";

export async function BookingCancellation({ booking, requestedAt }: { booking: BookingRecord; requestedAt: number }) {
  const db = await createClient();
  const { data } = await db.from("booking_cancellation_requests").select("status,admin_note").eq("booking_id",booking.database_id).maybeSingle();
  if (data) return <section className="rounded-xl border p-4 text-sm"><h2 className="font-semibold">Pengajuan pembatalan</h2>
    <p>{data.status==="pending"?"Menunggu peninjauan Admin":data.status==="approved"?"Disetujui":"Ditolak"}</p>
    {data.admin_note && <p>{data.admin_note}</p>}</section>;
  if (!["pending_review","approved","pending_payment","payment_received","confirmed"].includes(booking.booking_status) ||
    Date.parse(booking.service_date+"T"+booking.start_time+"+07:00") <= requestedAt) return null;
  return <details className="rounded-xl border p-4 text-sm">
    <summary className="cursor-pointer font-semibold">Ajukan pembatalan</summary>
    <form action={handleBookingCancellation} className="mt-3 space-y-2">
      <input type="hidden" name="id" value={booking.database_id} /><input type="hidden" name="code" value={booking.id} />
      <label className="block">Alasan pembatalan<textarea className="mt-1 block w-full rounded-lg border p-2" name="reason" maxLength={1000} required /></label>
      <button className="min-h-11 rounded-lg border px-3 font-semibold" name="operation" value="request">Kirim pengajuan</button>
    </form>
  </details>;
}
