"use client";

import { LocalizedText, LocalizedInput } from "@/lib/i18n/LocalizedText";
import { useState, useMemo } from "react";
import Link from "next/link";
import {
  Calendar,
  Clock,
  Car,
  CheckCircle2,
  ArrowRight,
  CreditCard,
  Search,
  Sparkles,
  Globe,
} from "lucide-react";
import type { BookingRecord } from "@/lib/services/booking";
import { getBookingPaymentState } from "@/lib/booking-payment-state";
import { formatIDR } from "@/lib/utils/currency";
import { bookingStatus } from "@/lib/utils/booking-status";

const tripDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
const deadlineDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const secondaryAction = "inline-flex min-h-11 items-center justify-center rounded-xl border border-slate-200 px-3 text-sm font-semibold text-[#255b70] hover:bg-slate-50 dark:border-neutral-700 dark:text-sky-200 dark:hover:bg-neutral-800";
const orderLabels: Record<string, string> = {
  pending_review: "Menunggu konfirmasi",
  approved: "Siap dibayar",
  pending_payment: "Siap dibayar",
  payment_received: "Pembayaran diterima",
  confirmed: "Terkonfirmasi",
  in_progress: "Sedang berlangsung",
  completed: "Selesai",
  cancelled_by_admin: "Dibatalkan",
  cancelled_by_buyer: "Dibatalkan",
  rejected: "Ditolak",
  refund_pending: "Refund ditinjau",
  refunded: "Dana dikembalikan",
};

type FilterTab = "semua" | "terkonfirmasi" | "siap_bayar" | "menunggu" | "selesai_batal";

export function BuyerPesananClient({
  orders,
  requestedAt,
}: {
  orders: BookingRecord[];
  requestedAt: number;
}) {
  const [activeTab, setActiveTab] = useState<FilterTab>("semua");
  const [searchQuery, setSearchQuery] = useState("");

  // Categorize orders
  const confirmedOrders = useMemo(
    () => orders.filter((o) => ["confirmed", "payment_received", "in_progress"].includes(o.booking_status)),
    [orders]
  );
  const approvedOrders = useMemo(
    () => orders.filter((o) => getBookingPaymentState(o, requestedAt).canPayInitial),
    [orders, requestedAt]
  );
  const waitingOrders = useMemo(
    () => orders.filter((o) => o.booking_status === "pending_review"),
    [orders]
  );
  const otherOrders = useMemo(
    () =>
      orders.filter((o) =>
        ["completed", "cancelled_by_admin", "cancelled_by_buyer", "rejected", "refunded", "refund_pending"].includes(o.booking_status) ||
        getBookingPaymentState(o, requestedAt).initialExpired
      ),
    [orders, requestedAt]
  );

  // Filter based on tab and search
  const filteredOrders = useMemo(() => {
    let list = orders;
    if (activeTab === "terkonfirmasi") list = confirmedOrders;
    else if (activeTab === "siap_bayar") list = approvedOrders;
    else if (activeTab === "menunggu") list = waitingOrders;
    else if (activeTab === "selesai_batal") list = otherOrders;

    if (!searchQuery.trim()) return list;

    const q = searchQuery.toLowerCase();
    return list.filter(
      (o) =>
        o.id.toLowerCase().includes(q) ||
        (o.product_name || "").toLowerCase().includes(q) ||
        (o.pickup_address || "").toLowerCase().includes(q) ||
        (o.service_date || "").includes(q)
    );
  }, [orders, activeTab, confirmedOrders, approvedOrders, waitingOrders, otherOrders, searchQuery]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-[#e4ebef] dark:border-neutral-800">
        <div>
          <span className="text-xs font-bold text-[#327691] dark:text-[#8abbd0] tracking-wider uppercase">
            <LocalizedText text={"PANEL PEMESAN"} />
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1e293b] dark:text-neutral-100 mt-1 tracking-tight">
            <LocalizedText text={"Pesanan Saya"} />
          </h1>
        </div>
        <Link
          href="/"
          className="hidden sm:inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#327691] hover:bg-[#2c6881] text-white text-xs sm:text-sm font-bold shadow-xs transition shrink-0"
        >
          <Globe size={15} />
          <span><LocalizedText text={"Ke Beranda Website"} /></span>
        </Link>
      </div>

      {/* FILTER TABS & SUMMARY COUNTERS */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          {/* Tab Buttons */}
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setActiveTab("semua")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === "semua"
                  ? "bg-[#1e293b] text-white shadow-xs"
                  : "bg-white dark:bg-neutral-800 text-[#64748b] dark:text-neutral-300 hover:bg-[#f1f5f9] border border-[#e4ebef] dark:border-neutral-700"
              }`}
            >
              <span><LocalizedText text={"Semua"} /></span>
              <span className={`px-2 py-0.2 rounded-full text-[10px] ${
                activeTab === "semua" ? "bg-white/20 text-white" : "bg-[#e2e8f0] dark:bg-neutral-700 text-[#1e293b] dark:text-neutral-200"
              }`}>
                {orders.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("terkonfirmasi")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === "terkonfirmasi"
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "bg-white dark:bg-neutral-800 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800"
              }`}
            >
              <CheckCircle2 size={13} />
              <span><LocalizedText text={"Kendaraan Terkonfirmasi"} /></span>
              <span className={`px-2 py-0.2 rounded-full text-[10px] ${
                activeTab === "terkonfirmasi" ? "bg-white/20 text-white" : "bg-emerald-100 text-emerald-900"
              }`}>
                {confirmedOrders.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("siap_bayar")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === "siap_bayar"
                  ? "bg-amber-600 text-white shadow-xs"
                  : "bg-white dark:bg-neutral-800 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 border border-amber-200 dark:border-amber-800"
              }`}
            >
              <Sparkles size={13} />
              <span><LocalizedText text={"Siap Dibayar"} /></span>
              <span className={`px-2 py-0.2 rounded-full text-[10px] ${
                activeTab === "siap_bayar" ? "bg-white/20 text-white" : "bg-amber-100 text-amber-900"
              }`}>
                {approvedOrders.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("menunggu")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === "menunggu"
                  ? "bg-sky-600 text-white shadow-xs"
                  : "bg-white dark:bg-neutral-800 text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/30 border border-sky-200 dark:border-sky-800"
              }`}
            >
              <Clock size={13} />
              <span><LocalizedText text={"Menunggu Konfirmasi"} /></span>
              <span className={`px-2 py-0.2 rounded-full text-[10px] ${
                activeTab === "menunggu" ? "bg-white/20 text-white" : "bg-sky-100 text-sky-900"
              }`}>
                {waitingOrders.length}
              </span>
            </button>

            <button
              onClick={() => setActiveTab("selesai_batal")}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1.5 ${
                activeTab === "selesai_batal"
                  ? "bg-neutral-600 text-white shadow-xs"
                  : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-50 dark:hover:bg-neutral-800 border border-neutral-200 dark:border-neutral-700"
              }`}
            >
              <span>Selesai &amp; Batal</span>
              <span className={`px-2 py-0.2 rounded-full text-[10px] ${
                activeTab === "selesai_batal" ? "bg-white/20 text-white" : "bg-neutral-100 text-neutral-800"
              }`}>
                {otherOrders.length}
              </span>
            </button>
          </div>

          {/* Search Box */}
          <div className="relative w-full sm:w-64">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
            <LocalizedInput
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari kode atau trip..."
              className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl bg-white dark:bg-neutral-900 border border-[#e4ebef] dark:border-neutral-700 focus:outline-none focus:ring-2 focus:ring-[#327691] text-[#1e293b] dark:text-neutral-100 placeholder-neutral-400"
            />
          </div>
        </div>
      </div>

      {/* ORDERS LIST */}
      {filteredOrders.length === 0 ? (
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-[#e4ebef] dark:border-neutral-800 p-8 sm:p-14 text-center shadow-xs">
          <Car size={52} className="mx-auto text-neutral-300 dark:text-neutral-600 mb-4" />
          <h3 className="text-lg font-bold text-[#1e293b] dark:text-neutral-100">
            {searchQuery
              ? `Tidak ada pesanan yang cocok dengan "${searchQuery}"`
              : activeTab === "terkonfirmasi"
              ? "Belum ada pesanan dengan status Kendaraan Terkonfirmasi"
              : activeTab === "siap_bayar"
              ? "Tidak ada pesanan yang menunggu pembayaran"
              : activeTab === "menunggu"
              ? "Tidak ada pesanan yang menunggu konfirmasi admin"
              : "Belum Ada Pesanan Jeep"}
          </h3>
          <div className="mt-6">
            <Link
              href="/sewa"
              className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-[#327691] hover:bg-[#2c6881] text-white text-xs sm:text-sm font-bold shadow-xs transition"
            >
              <span>Lihat Katalog Tour &amp; Sewa</span>
              <ArrowRight size={16} />
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const status = order.booking_status;
            const detail = `/buyer/pesanan/${order.id}`;
            const { initialExpired, canPayInitial, canPayBalance, hasBalance } = getBookingPaymentState(order, requestedAt);
            const paid = order.amount_paid > 0;
            const date = order.service_date ? tripDate.format(new Date(order.service_date + "T00:00:00Z")) : "Jadwal belum ditentukan";
            const label = initialExpired ? "Tenggat berakhir" : status === "payment_received" && paid
              ? hasBalance ? "DP diterima" : "Lunas"
              : orderLabels[status] ?? bookingStatus[status] ?? status;
            const tone = canPayInitial || initialExpired
              ? "bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200"
              : ["confirmed", "in_progress", "completed"].includes(status)
                ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                : "bg-slate-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-200";

            return (
              <article key={order.id} className="min-w-0 rounded-2xl border border-[#e4ebef] bg-white p-4 shadow-xs sm:p-5 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="break-all font-mono text-xs text-slate-600 dark:text-neutral-400">#{order.id}</span>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${tone}`}>{label}</span>
                </div>
                <h2 className="mt-2 break-words text-base font-extrabold text-slate-900 sm:text-lg dark:text-neutral-100">
                  <Link href={detail} className="hover:underline">{order.product_name || "Paket Jeep Trooper"}</Link>
                </h2>
                <p className="mt-1.5 flex items-center gap-2 text-sm text-slate-600 dark:text-neutral-300">
                  <Calendar size={15} className="shrink-0 text-[#327691]" aria-hidden="true" />
                  <span>{date}{order.start_time ? ` \u00b7 ${order.start_time.slice(0, 5)} WIB` : ""}</span>
                </p>
                {hasBalance && (
                  <p className="mt-2 text-xs font-semibold text-[#255b70] dark:text-sky-200">
                    <LocalizedText text={"DP"} />{" "}{formatIDR(order.amount_paid)}{" "}<LocalizedText text={"diterima"} />
                    {order.balance_deadline && ` \u00b7 Pelunasan ${deadlineDate.format(new Date(order.balance_deadline))} WIB`}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-slate-100 pt-3 dark:border-neutral-800">
                  <div>
                    <span className="block text-xs text-slate-600 dark:text-neutral-400"><LocalizedText text={hasBalance ? "Sisa tagihan" : "Total pesanan"} /></span>
                    <strong className="text-base text-slate-900 dark:text-neutral-100">{formatIDR(hasBalance ? order.remaining_amount : order.total_amount)}</strong>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
                    {paid && <Link href={detail + "/nota"} className={secondaryAction}><LocalizedText text={"Nota"} /></Link>}
                    <Link href={detail} className={secondaryAction}><LocalizedText text={"Lihat detail"} /></Link>
                    {(canPayInitial || canPayBalance) && (
                      <Link href={`/pesanan/${encodeURIComponent(order.id)}#pembayaran`} className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-3.5 text-center text-sm leading-tight font-bold text-white hover:bg-[#255b70]">
                        <CreditCard size={16} className="shrink-0" aria-hidden="true" />
                        <LocalizedText text={canPayBalance ? "Lanjut pelunasan" : order.locked_initial_payment ? "Lanjut bayar" : "Pilih pembayaran"} />
                      </Link>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

