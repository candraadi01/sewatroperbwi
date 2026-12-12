import { requireBuyer } from "@/lib/auth/helpers";
import { BuyerPortalLayout } from "@/components/layout/BuyerPortalLayout";
import { BuyerCheckoutForm } from "@/components/booking/BuyerCheckoutForm";

export const metadata = { title: "Ajukan booking | Portal Pelanggan", robots: { index: false, follow: false } };

export default async function BuyerCheckoutPage({ searchParams }: { searchParams: Promise<{ quote_id?: string }> }) {
  const { quote_id } = await searchParams;
  const quoteId = typeof quote_id === "string" ? quote_id.slice(0, 100) : "";
  const user = await requireBuyer(quoteId ? "/buyer/checkout?quote_id=" + encodeURIComponent(quoteId) : "/buyer/checkout");
  return <BuyerPortalLayout user={user} activeMenu="pesanan">
    <BuyerCheckoutForm key={quoteId} quoteId={quoteId} user={{ email: user.email, fullName: user.fullName, phone: user.phone }} />
  </BuyerPortalLayout>;
}
