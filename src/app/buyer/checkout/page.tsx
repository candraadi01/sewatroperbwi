import { requireBuyer } from "@/lib/auth/helpers";
import { BuyerPortalLayout } from "@/components/layout/BuyerPortalLayout";
import { BuyerCheckoutForm } from "@/components/booking/BuyerCheckoutForm";
import { getSiteSettings, siteDefaults, whatsappLink } from "@/lib/services/settings";
import { getBusinessSettings } from "@/lib/services/business";

export const metadata = { title: "Ajukan booking | Portal Pelanggan", robots: { index: false, follow: false } };

export default async function BuyerCheckoutPage({ searchParams }: { searchParams: Promise<{ quote_id?: string }> }) {
  const { quote_id } = await searchParams;
  const quoteId = typeof quote_id === "string" ? quote_id.slice(0, 100) : "";
  const user = await requireBuyer(quoteId ? "/buyer/checkout?quote_id=" + encodeURIComponent(quoteId) : "/buyer/checkout");
  const [settings, business] = await Promise.all([getSiteSettings(), getBusinessSettings()]);
  const contact = settings.contact_whatsapp !== siteDefaults.contact_whatsapp
    ? whatsappLink(settings.contact_whatsapp, "Halo Admin, saya ingin bertanya tentang pengajuan booking.") : null;
  return <BuyerPortalLayout user={user} activeMenu="pesanan">
    <BuyerCheckoutForm key={`${user.id}:${quoteId}`} quoteId={quoteId}
      user={{ id: user.id, email: user.email, fullName: user.fullName, phone: user.phone }}
      contact={contact} terms={{ version: business.version, text: business.terms_and_conditions }} />
  </BuyerPortalLayout>;
}
