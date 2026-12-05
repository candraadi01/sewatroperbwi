import Link from "next/link";
import { ProductCard } from "@/components/ProductCard";
import styles from "@/components/landing/cinematic.module.css";
import { getProducts } from "@/lib/services/catalog";
import { requireOwner } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { FleetForms, type FleetVehicle } from "@/components/fleet/FleetForms";

export default async function ArmadaPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  await requireOwner();
  const db = await createClient();
  const { data, error } = await db.from("fleet_vehicles").select("id,draft,published,publication_status,rejection_reason,is_fixture").order("updated_at", { ascending: false }).overrideTypes<FleetVehicle[], { merge: false }>();
  if (error) return <p className="notice-error">Daftar armada belum dapat dimuat.</p>;
  const { result } = await searchParams;
  const catalog = (await getProducts()).slice(0, 4);
  return (
    <div className="space-y-8">
      <FleetForms vehicles={data ?? []} result={result} />
      {catalog.length > 0 && (
        <section aria-labelledby="owner-package-catalog" className="mx-auto max-w-5xl space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="owner-package-catalog" className="text-xl font-bold">Referensi paket wisata</h2>
            <Link href="/sewa" className="text-sm font-semibold underline">Lihat katalog</Link>
          </div>
          <p className="text-sm text-slate-600 dark:text-neutral-300">Rute dari katalog umum. Penugasan kendaraan ditentukan oleh Admin.</p>
          <div className={`${styles.landing} ${styles.publicPageBackdrop} grid grid-cols-2 gap-3`}>
            {catalog.map((product) => <ProductCard key={product.id} product={product} compact readOnly />)}
          </div>
        </section>
      )}
    </div>
  );
}
