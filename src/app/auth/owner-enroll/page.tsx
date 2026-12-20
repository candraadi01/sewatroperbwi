import Link from "next/link";
import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth/helpers";
import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { TrooperBrand } from "@/components/layout/TrooperBrand";
import { OwnerEnrollButton } from "./OwnerEnrollButton";

export default async function OwnerEnrollPage() {
  const account = await getAuthUser();
  if (!account) redirect("/auth/login?redirectTo=%2Fauth%2Fowner-enroll");
  if (account.roles.includes("owner") || account.roles.includes("admin")) redirect("/owner");
  return <main className="grid min-h-svh place-items-center bg-[#f6f6f3] px-4 py-8 text-[#192127]">
    <div className="w-full max-w-md space-y-4">
      <Link href="/" className="inline-flex rounded-xl bg-[#192127] p-3 text-white"><TrooperBrand/></Link>
      <section className="space-y-5 rounded-2xl border border-[#dedfda] bg-white p-5 shadow-sm sm:p-8">
        <div><h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl"><LocalizedText text="Bergabung sebagai Owner"/></h1><p className="mt-2 text-sm text-[#53606a]"><LocalizedText text="Aktifkan akses mitra untuk akun Anda."/></p></div>
        <div className="rounded-xl bg-[#f3f5f4] p-3 text-sm"><strong className="block break-words">{account.fullName}</strong><p className="break-all text-[#53606a]">{account.email}</p></div>
        <OwnerEnrollButton/>
        <Link href="/buyer" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#805211] hover:underline"><LocalizedText text="Kembali ke portal Buyer"/></Link>
      </section>
    </div>
  </main>;
}
