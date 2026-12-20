import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
export default async function AccessDenied({ searchParams }: { searchParams: Promise<{ portal?: string }> }) {
  const owner = (await searchParams).portal === "owner";
  return (
    <section className="container-app py-24 max-w-xl">
      <h1 className="heading-1"><LocalizedText text={"Akun ini belum memiliki akses"} />{" "}<LocalizedText text={owner ? "Owner" : "Admin"} /></h1>
      <p className="my-6 text-neutral-600">
        <LocalizedText text={owner ? "Aktifkan akses Owner pada akun Anda untuk mulai mengelola armada." : "Masuk dengan akun Admin yang sudah diberi akses oleh pengelola."} />
      </p>
      <div className="flex flex-wrap gap-4">
        {owner && <Link className="action-link" href="/auth/owner-enroll"><LocalizedText text="Daftar sebagai Owner"/></Link>}
        <Link className="action-link" href="/buyer"><LocalizedText text={"Buka portal Buyer"} /></Link>
        <Link className="action-link" href={owner ? "/auth/login?redirectTo=%2Fowner" : "/auth/admin"}><LocalizedText text={"Masuk dengan akun lain"} /></Link>
      </div>
    </section>
  );
}
