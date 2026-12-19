import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { requireBuyer } from "@/lib/auth/helpers";
import { getOwnBookings } from "@/lib/services/booking";
import { BuyerPortalLayout } from "@/components/layout/BuyerPortalLayout";
import { BuyerPesananClient } from "./BuyerPesananClient";

export const metadata = {
  title: "Pesanan Saya | Portal Pelanggan Sewa Trooper BWI",
  description: "Daftar histori dan status pemesanan sewa Jeep Trooper Banyuwangi Anda.",
};

export default async function BuyerPesananPage({ searchParams }: { searchParams: Promise<{ submitted?: string }> }) {
  const user = await requireBuyer("/buyer/pesanan");
  const [orders, { submitted }] = await Promise.all([getOwnBookings(), searchParams]);

  return (
    <BuyerPortalLayout user={user} activeMenu="pesanan">
      {typeof submitted === "string" && orders.some((order) => order.id === submitted) &&
        <p role="status" className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"><LocalizedText text={"Pengajuan booking terkirim. Pantau statusnya di Pesanan Saya."} /></p>}
      <BuyerPesananClient orders={orders} requestedAt={new Date().getTime()} />
    </BuyerPortalLayout>
  );
}
