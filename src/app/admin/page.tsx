import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { ArrowRight, CalendarDays, Car, Clock, CreditCard, Package, ShoppingBag, Wallet } from "lucide-react";
import { cn } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/helpers";
import { getAllBookings } from "@/lib/services/booking";
import { bookingStatus } from "@/lib/utils/booking-status";
import { formatIDR } from "@/lib/utils/currency";
import { formatDateShort } from "@/lib/utils/date";

const statusLabels: Record<string, string> = {
  pending_review: "Perlu ditinjau",
  approved: "Menunggu bayar",
  pending_payment: "Menunggu bayar",
  payment_received: "Pembayaran diterima",
  confirmed: "Terkonfirmasi",
  in_progress: "Berlangsung",
  completed: "Selesai",
  cancelled: "Dibatalkan",
};

const neutralTone = "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300";
const statusTones: Record<string, string> = {
  pending_review: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  approved: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-300",
  payment_received: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-300",
  confirmed: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300",
  refund_pending: "bg-purple-100 text-purple-900 dark:bg-purple-950 dark:text-purple-300",
};

const catalogLinks = [
  { href: "/admin/armada", title: "Publikasi Armada", description: "Tinjau pengajuan armada dari Owner.", icon: Car, tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300" },
  { href: "/admin/produk", title: "Tour & Armada", description: "Kelola paket, tarif, dan jadwal katalog.", icon: Package, tone: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-300" },
];

export default async function AdminDashboardPage() {
  await requireAdmin();
  const bookings = await getAllBookings();
  const countStatus = (status: string) => bookings.filter((booking) => booking.booking_status === status).length;
  const pendingReview = countStatus("pending_review");
  const bookingValue = bookings
    .filter((booking) => !booking.booking_status.includes("cancel"))
    .reduce((total, booking) => total + (booking.total_amount || 0), 0);
  const metrics = [
    { label: "Perlu ditinjau", value: pendingReview, href: "/admin/pesanan?status=pending_review", icon: Clock, tone: statusTones.pending_review },
    { label: "Menunggu bayar", value: countStatus("approved"), href: "/admin/pesanan?status=approved", icon: CreditCard, tone: statusTones.approved },
    { label: "Trip terkonfirmasi", value: countStatus("confirmed"), href: "/admin/pesanan?status=confirmed", icon: Car, tone: statusTones.confirmed },
    { label: "Nilai pesanan", value: formatIDR(bookingValue), href: "/admin/laporan", icon: Wallet, tone: neutralTone },
  ];

  return (
    <div className="space-y-5 text-[#263b46] dark:text-neutral-100 sm:space-y-7">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl"><LocalizedText text={"Dashboard Admin"} /></h1>
        <Link href="/admin/pesanan" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#2c6881] px-3 text-sm font-bold text-white hover:bg-[#23566c]">
          <ShoppingBag size={16} aria-hidden="true" />
          <LocalizedText text={"Kelola pesanan"} />
        </Link>
      </header>

      <section aria-label="Ringkasan pesanan" className="grid grid-cols-2 gap-2.5 sm:gap-4 xl:grid-cols-4">
        {metrics.map(({ label, value, href, icon: Icon, tone }) => (
          <Link key={href} href={href}
            className={cn(
              "min-w-0 rounded-2xl border border-[#e4ebef] bg-white p-3 shadow-xs transition-colors hover:border-[#327691] sm:p-4 dark:border-neutral-800 dark:bg-neutral-900",
              href.endsWith("pending_review") && pendingReview > 0 && "border-amber-300 bg-amber-50/70 hover:border-amber-500 dark:border-amber-700 dark:bg-amber-950/50",
            )}>
            <div className="flex items-start justify-between gap-1.5">
              <span className="text-xs leading-snug font-semibold text-[#53636d] sm:text-sm dark:text-neutral-300">{label}</span>
              <span className={cn("shrink-0 rounded-lg p-1.5", tone)}>
                <Icon size={15} aria-hidden="true" />
              </span>
            </div>
            <p className="mt-2 break-words text-lg font-extrabold tracking-tight tabular-nums sm:text-2xl">{value}</p>
          </Link>
        ))}
      </section>

      <section aria-labelledby="admin-recent-orders" className="rounded-2xl border border-[#e4ebef] bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
        <header className="flex flex-wrap items-center justify-between gap-x-3 px-3.5 py-1.5 sm:px-5">
          <h2 id="admin-recent-orders" className="font-extrabold sm:text-lg"><LocalizedText text={"Pesanan terbaru"} /></h2>
          <Link href="/admin/pesanan" className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-[#2c6881] hover:underline dark:text-[#8abbd0]">
            <LocalizedText text={"Lihat semua"} />{" "}<ArrowRight size={14} aria-hidden="true" />
          </Link>
        </header>

        {bookings.length ? (
          <ul className="divide-y divide-[#e4ebef] border-t border-[#e4ebef] dark:divide-neutral-800 dark:border-neutral-800">
            {bookings.slice(0, 4).map((booking) => {
              const { id, booking_status: status } = booking;
              const query = new URLSearchParams({ q: id });
              if (status === "pending_review") query.set("status", status);

              return (
                <li key={id}>
                  <Link href={"/admin/pesanan?" + query}
                    className={cn(
                      "grid gap-2 border-s-4 px-3.5 py-3 transition-colors focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#327691] sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5",
                      status === "pending_review"
                        ? "border-s-amber-400 bg-amber-50 hover:bg-amber-100/70 dark:bg-amber-950/40 dark:hover:bg-amber-950/70"
                        : "border-s-transparent hover:bg-[#f8fafc] dark:hover:bg-neutral-800/60",
                    )}
                    aria-label={(status === "pending_review" ? "Tinjau pesanan " : "Lihat pesanan ") + id}>
                    <div className="min-w-0 space-y-1">
                      <h3 className="text-sm font-bold wrap-break-word">{booking.product_name}</h3>
                      <p className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#53636d] dark:text-neutral-400">
                        <span className="wrap-break-word">{booking.contact_name}</span>
                        {booking.account_email && <span className="wrap-break-word">{booking.account_email}</span>}
                        <span className="inline-flex items-center gap-1">
                        <CalendarDays size={13} aria-hidden="true" /> {formatDateShort(booking.service_date)}
                        </span>
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                      <span className={cn("rounded-full px-2 py-1 text-[11px] font-semibold", statusTones[status] ?? neutralTone)}>
                        {status === "pending_review" ? "Pesanan baru" : status === "payment_received" && booking.amount_paid > 0
                          ? booking.remaining_amount > 0 ? "DP diterima" : "Lunas"
                          : statusLabels[status] ?? bookingStatus[status] ?? status}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-sm font-bold">
                        {formatIDR(booking.total_amount)}
                        <ArrowRight size={14} aria-hidden="true" className="text-[#327691] dark:text-[#8abbd0]" />
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="border-t border-[#e4ebef] px-4 py-8 text-center text-sm text-[#53636d] dark:border-neutral-800 dark:text-neutral-400">
            <LocalizedText text={"Belum ada pesanan."} />
          </p>
        )}
      </section>

      <section aria-labelledby="admin-catalog-links">
        <h2 id="admin-catalog-links" className="mb-3 font-extrabold sm:text-lg"><LocalizedText text={"Kelola katalog"} /></h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-4">
          {catalogLinks.map(({ href, title, description, icon: Icon, tone }) => (
            <Link key={href} href={href} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-[#e4ebef] bg-white p-3.5 shadow-xs transition-colors hover:border-[#327691] focus-visible:outline-2 focus-visible:outline-[#327691] sm:p-4 dark:border-neutral-800 dark:bg-neutral-900">
              <span className={cn("grid size-11 shrink-0 place-items-center rounded-xl", tone)}>
                <Icon size={20} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold sm:text-base">{title}</span>
                <span className="mt-0.5 block text-xs text-[#53636d] dark:text-neutral-400">{description}</span>
              </span>
              <ArrowRight size={16} aria-hidden="true" className="shrink-0 text-[#327691] dark:text-[#8abbd0]" />
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
