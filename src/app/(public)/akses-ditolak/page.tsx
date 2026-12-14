import Link from "next/link";
export default async function AccessDenied({ searchParams }: { searchParams: Promise<{ portal?: string }> }) {
  const owner = (await searchParams).portal === "owner";
  return (
    <section className="container-app py-24 max-w-xl">
      <h1 className="heading-1">Akun ini belum memiliki akses {owner ? "Owner" : "Admin"}</h1>
      <p className="my-6 text-neutral-600">
        {owner ? "Hubungi pengelola untuk mengaktifkan akses Owner pada akun Anda." : "Masuk dengan akun Admin yang sudah diberi akses oleh pengelola."}
      </p>
      <div className="flex flex-wrap gap-4">
        <Link className="action-link" href="/buyer">Buka portal Buyer</Link>
        <Link className="action-link" href={owner ? "/auth/login?redirectTo=%2Fowner" : "/auth/admin"}>Masuk dengan akun lain</Link>
      </div>
    </section>
  );
}
