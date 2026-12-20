import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Calendar, FileText, MapPin, MessageCircle, Users } from "lucide-react";
import { getFleetColorDisplay } from "@/lib/fleet-color-options";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { BookingCancellation } from "@/components/booking/BookingCancellation";
import { BookingAlternativeOffer, type BookingAlternative } from "@/components/booking/BookingAlternativeOffer";
import { createClient } from "@/lib/supabase/server";
import { PaymentButton } from "@/components/PaymentButton";
import { requireBuyer } from "@/lib/auth/helpers";
import { getBookingPaymentState } from "@/lib/booking-payment-state";
import { getBookingById } from "@/lib/services/booking";
import { getSiteSettings, whatsappLink } from "@/lib/services/settings";
import { formatIDR } from "@/lib/utils/currency";

const tripDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
const deadlineDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const panel = "min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-6";
const secondary = "inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-[#255b70] hover:bg-slate-50";
const statuses: Record<string, string> = {
  pending_review: "Menunggu konfirmasi",
  approved: "Siap dibayar",
  pending_payment: "Menunggu pembayaran",
  payment_received: "Pembayaran diterima",
  confirmed: "Trip terkonfirmasi",
  in_progress: "Trip berlangsung",
  completed: "Trip selesai",
  rejected: "Pengajuan ditolak",
  cancelled_by_buyer: "Dibatalkan",
  cancelled_by_admin: "Dibatalkan",
  refund_pending: "Refund ditinjau",
  refunded: "Dana dikembalikan",
};

export default async function Order({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cancel?: string }>;
}) {
  const { id } = await params;
  await requireBuyer("/pesanan/" + encodeURIComponent(id));
  const [b, settings, { cancel }] = await Promise.all([getBookingById(id), getSiteSettings(), searchParams]);
  if (!b) notFound();

  const status = b.booking_status;
  const db = await createClient();
  const { data: alternative } = status === "pending_review" ? await db.from("booking_alternative_offers").select("id,service_date,start_time,vehicle_names,reason,expires_at,status").eq("booking_id",b.database_id).eq("status","pending").maybeSingle() : {data:null};
  const requestedAt = new Date().getTime();
  const paid = b.amount_paid > 0;
  const { initialExpired, canPayInitial, hasBalance, balanceExpired } = getBookingPaymentState(b, requestedAt);
  const fullyPaid = paid && (b.remaining_amount <= 0 || b.amount_paid >= b.total_amount);
  const cancelled = ["cancelled_by_buyer", "cancelled_by_admin", "refund_pending", "refunded", "rejected"].includes(status);
  const contact = whatsappLink(settings.contact_whatsapp, "Halo Admin, saya ingin menanyakan pesanan #" + b.id + ".");
  const driver = fullyPaid && b.assigned_driver_phone
    ? whatsappLink(b.assigned_driver_phone, "Halo, saya pemesan #" + b.id + ".") : null;
  const sandbox = !midtransIsLive();

  return (
    <div className="min-h-screen bg-[#f4f7f9] pb-16 text-slate-900">
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-4 sm:px-6 sm:py-7">
        <Link href="/pesanan" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#255b70] hover:underline">
          <ArrowLeft size={16} aria-hidden="true" />{" "}<LocalizedText text={"Riwayat pesanan"} />
        </Link>
        <header className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="break-all font-mono text-xs text-slate-600">#{b.id}</p>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${cancelled ? "bg-rose-50 text-rose-800" : canPayInitial || initialExpired ? "bg-amber-50 text-amber-900" : "bg-[#e9f3f7] text-[#255b70]"}`}>
              {initialExpired ? "Tenggat pembayaran berakhir" : status === "payment_received" ? fullyPaid ? "Lunas" : "DP diterima" : statuses[status] ?? "Lihat status pesanan"}
            </span>
          </div>
          <h1 className="mt-2 break-words text-xl font-extrabold tracking-tight sm:text-3xl">{b.product_name}</h1>
          {status === "pending_review" && <p className="mt-2 text-sm text-slate-600"><LocalizedText text={"Pembayaran tersedia setelah Admin menyetujui pesanan."} /></p>}
          {cancelled && b.rejection_reason && <p className="mt-2 break-words text-sm text-slate-700">{b.rejection_reason}</p>}
        </header>

        {alternative && <BookingAlternativeOffer key={alternative.id} offer={alternative as BookingAlternative} total={b.total_amount} requestedAt={requestedAt}/>}
        <div className="grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section id="pembayaran" className={panel + " scroll-mt-28 space-y-3 md:col-start-2 md:row-start-1"} aria-labelledby="payment-title">
            <h2 id="payment-title" className="font-extrabold"><LocalizedText text={"Pembayaran"} /></h2>
            <dl className="space-y-2 text-sm tabular-nums">
              <div className="flex justify-between gap-3"><dt><LocalizedText text={"Total tagihan"} /></dt><dd className="text-right font-bold">{formatIDR(b.total_amount)}</dd></div>
              {paid && <div className="flex justify-between gap-3"><dt><LocalizedText text={"Sudah dibayar"} /></dt><dd className="text-right font-semibold">{formatIDR(b.amount_paid)}</dd></div>}
              {hasBalance && <div className="flex justify-between gap-3"><dt><LocalizedText text={"Sisa tagihan"} /></dt><dd className="text-right font-bold">{formatIDR(b.remaining_amount)}</dd></div>}
            </dl>
            {hasBalance && <p className="rounded-xl bg-[#edf6f9] px-3 py-2.5 text-sm font-semibold text-[#255b70]"><LocalizedText text={"DP diterima. Sisa"} />{" "}{formatIDR(b.remaining_amount)}{" "}<LocalizedText text={"belum lunas."} /></p>}
            {fullyPaid && !cancelled && <p className="rounded-xl bg-emerald-50 px-3 py-2.5 text-sm font-semibold text-emerald-800"><LocalizedText text={"Lunas. Pembayaran telah terverifikasi."} /></p>}
            {canPayInitial ? (
              <>
                {b.initial_payment_deadline && <p className="text-xs font-semibold text-amber-900"><LocalizedText text={"Bayar sebelum"} />{" "}{deadlineDate.format(new Date(b.initial_payment_deadline))} WIB</p>}
                <PaymentButton sandbox={sandbox} code={b.id} totalAmount={b.total_amount}
                  dpAmount={b.dp_amount} lockedPayment={b.locked_initial_payment}
                  defaultChoice={b.payment_choice === "full" ? "full" : "dp"}
                  balanceDeadlineLabel={b.balance_deadline ? deadlineDate.format(new Date(b.balance_deadline)) + " WIB" : undefined} />
              </>
            ) : initialExpired ? (
              <p className="text-sm text-amber-900"><LocalizedText text={"Hubungi Admin untuk meninjau tenggat pembayaran."} /></p>
            ) : hasBalance && (
              <>
                {b.balance_deadline && <p className="text-xs font-semibold text-amber-900"><LocalizedText text={"Tenggat pelunasan"} />{" "}{deadlineDate.format(new Date(b.balance_deadline))} WIB</p>}
                {balanceExpired ? <p className="text-sm text-amber-900"><LocalizedText text={"Hubungi Admin untuk meninjau tenggat pelunasan."} /></p> :
                  <PaymentButton sandbox={sandbox} code={b.id} label={"Lunasi " + formatIDR(b.remaining_amount)} />}
              </>
            )}
            {paid && <Link href={`/pesanan/${b.id}/nota`} className={secondary}><FileText size={15} aria-hidden="true" />{" "}<LocalizedText text={"Lihat nota"} /></Link>}
          </section>

          <section className={panel + " md:col-start-1 md:row-start-1"} aria-labelledby="trip-title">
            <h2 id="trip-title" className="font-extrabold"><LocalizedText text={"Rincian trip"} /></h2>
            <dl className="mt-2 divide-y divide-slate-100 text-sm">
              <div className="flex gap-3 py-3"><Calendar size={17} className="mt-0.5 shrink-0 text-[#327691]" aria-hidden="true" /><div>
                <dt className="text-xs text-slate-600"><LocalizedText text={"Jadwal"} /></dt>
                <dd className="font-semibold">{b.service_date ? tripDate.format(new Date(b.service_date + "T00:00:00Z")) : "Belum ditentukan"}{b.start_time && " \u00b7 " + b.start_time.slice(0, 5) + " WIB"}</dd>
              </div></div>
              <div className="flex gap-3 py-3"><Users size={17} className="mt-0.5 shrink-0 text-[#327691]" aria-hidden="true" /><div>
                <dt className="text-xs text-slate-600"><LocalizedText text={"Peserta dan armada"} /></dt>
                <dd className="font-semibold">{b.num_passengers} orang &middot; {b.num_units}{" "}<LocalizedText text={"Jeep"} /></dd>
                {b.preferred_color && <dd className="text-xs text-slate-600"><LocalizedText text={"Warna diminta:"} />{" "}{getFleetColorDisplay(b.preferred_color).label}</dd>}
              </div></div>
              <div className="flex gap-3 py-3"><MapPin size={17} className="mt-0.5 shrink-0 text-[#327691]" aria-hidden="true" /><div className="min-w-0">
                <dt className="text-xs text-slate-600"><LocalizedText text={"Titik jemput"} /></dt><dd className="break-words font-semibold">{b.pickup_address || "Belum ditentukan"}</dd>
              </div></div>
            </dl>
            <details className="border-t border-slate-100 pt-2 text-sm">
              <summary className="cursor-pointer py-2 font-semibold text-[#255b70]"><LocalizedText text={"Kontak pemesan"} /></summary>
              <p className="break-words pb-2">{b.contact_name}{b.contact_phone && " \u00b7 " + b.contact_phone}</p>
            </details>
          </section>
        </div>

        <div className="space-y-3">
          {(contact || driver) && <div className="flex flex-wrap gap-2">
            {contact && <a href={contact} target="_blank" rel="noopener noreferrer" className={secondary}><MessageCircle size={15} aria-hidden="true" />{" "}<LocalizedText text={"Hubungi Admin"} /></a>}
            {driver && <a href={driver} target="_blank" rel="noopener noreferrer" className={secondary}><MessageCircle size={15} aria-hidden="true" /> {b.assigned_driver_name || "Hubungi sopir"}</a>}
          </div>}
          {cancel === "invalid" && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900"><LocalizedText text={"Pengajuan pembatalan belum dapat disimpan."} /></p>}
          <BookingCancellation booking={b} requestedAt={requestedAt} />
        </div>
      </div>
    </div>
  );
}
