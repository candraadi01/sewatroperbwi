import { BuyerProfileClient } from "@/app/buyer/profil/BuyerProfileClient";
import { requireAdmin } from "@/lib/auth/helpers";
import { ChangePasswordForm } from "@/components/account/ChangePasswordForm";

export const metadata = { title: "Profil Admin | Sewa Trooper Banyuwangi" };

export default async function AdminProfilePage() {
  const user = await requireAdmin();
  return <div className="space-y-5"><BuyerProfileClient user={user} admin /><ChangePasswordForm /></div>;
}
