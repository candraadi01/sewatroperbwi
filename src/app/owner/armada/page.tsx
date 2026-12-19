import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { ProductCard } from "@/components/ProductCard";
import styles from "@/components/landing/cinematic.module.css";
import { getProducts } from "@/lib/services/catalog";
import { requireOwner } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { FleetForms, type FleetVehicle } from "@/components/fleet/FleetForms";

import { FleetSchedulePage, type CatalogScheduleSearch } from "@/components/fleet/FleetSchedulePage";

export default async function ArmadaPage({ searchParams }: { searchParams: Promise<CatalogScheduleSearch> }) {
  const owner = await requireOwner("/owner/armada");
  const db = await createClient();
  const { data, error } = await db.from("fleet_vehicles")
    .select("id,draft,published,publication_status,rejection_reason,is_fixture,updated_at")
    .eq("owner_id", owner.id).order("updated_at", { ascending: false })
    .overrideTypes<FleetVehicle[], { merge: false }>();
  if (error) return <p className="notice-error"><LocalizedText text={"Daftar armada belum dapat dimuat."} /></p>;
  const search = await searchParams;
  const { result } = search;
  const catalog = (await getProducts()).slice(0, 4);
  return (
    <div className="space-y-8">
      <FleetForms vehicles={data ?? []} result={search.vehicle || search.catalogId ? undefined : result} />
      {(search.vehicle || search.catalogId) && <section id="jadwal-armada" className="mx-auto max-w-6xl scroll-mt-24 space-y-3 rounded-2xl border border-slate-200 p-3 sm:p-5">
        <div className="flex items-center justify-between gap-2"><h2 className="text-xl font-bold"><LocalizedText text={"Atur jadwal armada"} /></h2><Link className="text-sm font-semibold underline" href="/owner/armada"><LocalizedText text={"Tutup jadwal"} /></Link></div>
        <FleetSchedulePage ownerId={owner.id} search={search} inline />
      </section>}
      {catalog.length > 0 && (
        <section aria-labelledby="owner-package-catalog" className="mx-auto max-w-6xl space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="owner-package-catalog" className="text-xl font-bold"><LocalizedText text={"Referensi paket wisata"} /></h2>
            <Link href="/sewa" className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold dark:border-neutral-700 dark:bg-neutral-900"><LocalizedText text={"Lihat katalog"} /></Link>
          </div>
          <p className="text-sm text-slate-600 dark:text-neutral-300"><LocalizedText text={"Rute dari katalog umum. Penugasan kendaraan ditentukan oleh Admin."} /></p>
          <div className={`${styles.landing} ${styles.publicPageBackdrop} grid grid-cols-2 gap-3 xl:grid-cols-4`}>
            {catalog.map((product) => <ProductCard key={product.id} product={product} compact readOnly />)}
          </div>
        </section>
      )}
    </div>
  );
}
