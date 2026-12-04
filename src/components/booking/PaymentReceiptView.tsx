"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { formatIDR } from "@/lib/utils/currency";
import { summarizeVerifiedPayments, type VerifiedBookingPayment } from "@/lib/booking-documents";
import type { BookingRecord } from "@/lib/services/booking";

const paymentNames = { dp: "DP", full: "Bayar lunas", balance: "Pelunasan" };
const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });

export function PaymentReceiptView({ booking, payments, backUrl = "/buyer/pesanan", ticketUrl }: {
  booking: BookingRecord; payments: VerifiedBookingPayment[]; backUrl?: string; ticketUrl?: string;
}) {
  const { received, remaining, sandbox } = summarizeVerifiedPayments(booking.total_amount, payments);
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 print:bg-white">
      <div className="mx-auto max-w-2xl space-y-4">
        <nav aria-label="Dokumen pesanan" className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Link href={backUrl} className="inline-flex min-h-11 items-center gap-2 font-semibold"><ArrowLeft size={16} /> Kembali</Link>
          <div className="flex flex-wrap items-center gap-3">
            {ticketUrl && <Link href={ticketUrl} className="inline-flex min-h-11 items-center px-3 font-semibold">E-Tiket</Link>}
            {payments.length > 0 && <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-amber-400 px-4 font-semibold text-slate-950"><Printer size={16} /> Cetak / Simpan PDF</button>}
          </div>
        </nav>
        <article className="rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 sm:p-8 print:border-0">
          <header className="space-y-2">
            {sandbox && <span className="inline-flex rounded-full bg-amber-100 px-3 py-1 text-xs font-bold text-amber-950">SIMULASI MIDTRANS SANDBOX</span>}
            <h1 className="text-2xl font-bold">{payments.length ? "Bukti pembayaran" : "Ringkasan tagihan"}</h1>
            <p className="font-mono text-xs">{booking.id}</p>
            <p className="font-semibold">{booking.product_name}</p>
            <p className="text-sm text-slate-600">{booking.service_date} ? {booking.contact_name}</p>
          </header>
          {payments.length ? (
            <ul className="my-5 divide-y divide-slate-200 rounded-xl border border-slate-200">
              {payments.map(payment => <li key={payment.id} className="flex flex-wrap justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <p className="font-semibold">{paymentNames[payment.purpose]}{payment.environment === "sandbox" ? " ? SIMULASI" : ""}</p>
                  <p className="text-xs text-slate-600">{date.format(new Date(payment.recordedAt))} WIB</p>
                  <p className="break-all font-mono text-xs text-slate-600">{payment.orderId}</p>
                </div>
                <strong className="text-sm">{formatIDR(payment.amount)}</strong>
              </li>)}
            </ul>
          ) : <p className="my-5 rounded-xl bg-amber-50 p-4 text-sm text-amber-950">Belum ada pembayaran yang terverifikasi untuk pesanan ini.</p>}
          <dl className="space-y-2 text-sm">
            <div className="flex justify-between gap-4"><dt>Total tagihan</dt><dd>{formatIDR(booking.total_amount)}</dd></div>
            <div className="flex justify-between gap-4"><dt>Pembayaran terverifikasi</dt><dd>{formatIDR(received)}</dd></div>
            <div className="flex justify-between gap-4 border-t border-slate-200 pt-2 font-bold"><dt>Sisa tagihan</dt><dd>{formatIDR(remaining)}</dd></div>
          </dl>
        </article>
      </div>
    </main>
  );
}
