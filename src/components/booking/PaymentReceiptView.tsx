"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { ArrowLeft, Printer, ReceiptText } from "lucide-react";
import { formatIDR } from "@/lib/utils/currency";
import { summarizeVerifiedPayments, type VerifiedBookingPayment } from "@/lib/booking-documents";
import type { BookingRecord } from "@/lib/services/booking";

const paymentNames = { dp: "Uang muka (DP)", full: "Bayar lunas", balance: "Pelunasan" };
const transactionDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const tripDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" });

export function PaymentReceiptView({ booking, payments, backUrl = "/buyer/pesanan" }: {
  booking: BookingRecord; payments: VerifiedBookingPayment[]; backUrl?: string;
}) {
  const { received, remaining, sandbox } = summarizeVerifiedPayments(booking.total_amount, payments);
  const verified = payments.length > 0;
  const status = sandbox ? "Uji coba" : !verified ? "Belum terverifikasi" : remaining > 0 ? "Dibayar sebagian" : "Lunas";
  return (
    <main className="min-h-screen bg-[#f4f7f9] px-4 py-6 text-slate-900 sm:py-10 print:min-h-0 print:bg-white print:p-0">
      <div className="mx-auto max-w-2xl space-y-3">
        <nav aria-label="Dokumen pesanan" className="flex flex-wrap items-center justify-between gap-2 print:hidden">
          <Link href={backUrl} className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-[#255b70]"><ArrowLeft size={16} aria-hidden="true" />{" "}<LocalizedText text={"Kembali"} /></Link>
          {verified && <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#27667d] px-4 text-sm font-bold text-white hover:bg-[#1b5064]"><Printer size={16} aria-hidden="true" />{" "}<LocalizedText text={"Cetak / Simpan PDF"} /></button>}
        </nav>
        <article className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm print:rounded-none print:shadow-none">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 bg-[#eef6f8] px-5 py-5 sm:px-8 print:bg-white">
            <div>
              <p className="flex items-center gap-2 text-xs font-bold text-[#255b70]"><ReceiptText size={17} aria-hidden="true" />{" "}<LocalizedText text={"Sewa Trooper Banyuwangi"} /></p>
              <h1 className="mt-2 text-2xl font-extrabold tracking-tight sm:text-3xl"><LocalizedText text={verified ? "Nota pembayaran" : "Ringkasan tagihan"} /></h1>
              <p className="mt-1 break-all font-mono text-xs text-slate-600">{booking.id}</p>
            </div>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${!sandbox && verified && remaining === 0 ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-950"}`}>{status}</span>
          </header>
          <div className="space-y-5 p-5 sm:p-8">
            {sandbox && <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><LocalizedText text={"Transaksi bertanda uji coba tidak memindahkan dana."} /></p>}
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="sm:col-span-2"><dt className="text-xs text-slate-600"><LocalizedText text={"Paket"} /></dt><dd className="font-bold">{booking.product_name}</dd></div>
              <div><dt className="text-xs text-slate-600"><LocalizedText text={"Pemesan"} /></dt><dd className="break-words font-semibold">{booking.contact_name}</dd></div>
              <div><dt className="text-xs text-slate-600"><LocalizedText text={"Tanggal trip"} /></dt><dd className="font-semibold">{booking.service_date ? tripDate.format(new Date(booking.service_date + "T00:00:00Z")) : "Belum ditentukan"}</dd></div>
            </dl>
            <section aria-labelledby="verified-transactions" className="space-y-2">
              <h2 id="verified-transactions" className="text-sm font-bold"><LocalizedText text={"Riwayat transaksi"} /></h2>
              {verified ? (
                <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200">
                  {payments.map((payment) => <li key={payment.id} className="flex flex-wrap items-start justify-between gap-2 px-3 py-3 sm:px-4 print:break-inside-avoid">
                    <div className="min-w-0 flex-[1_1_12rem]">
                      <p className="text-sm font-bold">{paymentNames[payment.purpose]}{payment.environment === "sandbox" && " · Uji coba"}</p>
                      <p className="mt-1 text-xs text-slate-600">{transactionDate.format(new Date(payment.recordedAt))} WIB</p>
                      <p className="break-all text-xs text-slate-600"><LocalizedText text={"Ref."} />{" "}{payment.orderId}</p>
                    </div>
                    <strong className="text-sm tabular-nums">{formatIDR(payment.amount)}</strong>
                  </li>)}
                </ul>
              ) : <p className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700"><LocalizedText text={"Belum ada pembayaran terverifikasi."} /></p>}
            </section>
            <dl className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm tabular-nums print:break-inside-avoid print:bg-white">
              <div className="flex justify-between gap-3"><dt><LocalizedText text={"Total tagihan"} /></dt><dd className="text-right">{formatIDR(booking.total_amount)}</dd></div>
              <div className="flex justify-between gap-3"><dt><LocalizedText text={"Pembayaran terverifikasi"} /></dt><dd className="text-right">{formatIDR(received)}</dd></div>
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-2 font-bold"><dt><LocalizedText text={"Sisa tagihan"} /></dt><dd className="text-right text-base">{formatIDR(remaining)}</dd></div>
            </dl>
          </div>
        </article>
      </div>
    </main>
  );
}
