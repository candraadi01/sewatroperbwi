import { setPackageFleet } from "@/app/fleet-actions";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { FleetForms, type FleetVehicle } from "@/components/fleet/FleetForms";

export default async function ArmadaPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  await requireAdmin();
  const db = await createClient();
  const { data, error } = await db.from("fleet_vehicles").select("id,draft,published,publication_status,rejection_reason,is_fixture").order("updated_at", { ascending: false }).overrideTypes<FleetVehicle[], { merge: false }>();
  if (error) return <p className="notice-error">Daftar armada belum dapat dimuat.</p>;
  const { result } = await searchParams;
  const [packages, links] = await Promise.all([
    db.from("products").select("id,name").eq("status","active").eq("is_sample_data", false).is("fleet_vehicle_id", null).order("name"),
    db.from("fleet_package_vehicles").select("product_id,vehicle_id"),
  ]);
  const published = data?.filter((vehicle) => vehicle.published) ?? [];
  return <div className="mx-auto max-w-5xl space-y-8">
    <FleetForms vehicles={data ?? []} result={result} admin />
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Ketersediaan per paket</h2>
      <p className="text-sm">Pilih unit yang bisa melayani tiap paket. Satu unit dapat melayani beberapa paket. Paket tanpa unit terdaftar menunggu konfirmasi manual.</p>
      {packages.error || links.error ? <p role="alert">Kapasitas paket belum dapat dimuat.</p> : (
        packages.data?.map((product) => <details key={product.id} className="rounded-xl border p-4">
          <summary className="cursor-pointer font-semibold">{product.name}</summary>
          <form action={setPackageFleet} className="mt-3 space-y-3">
            <input type="hidden" name="product" value={product.id} />
            {published.length ? <fieldset className="grid gap-2 sm:grid-cols-2">
              <legend className="sr-only">Unit yang dapat melayani paket</legend>
              {published.map((vehicle) => <label key={vehicle.id} className="flex min-h-11 items-center gap-2">
                <input type="checkbox" name="vehicle" value={vehicle.id}
                  defaultChecked={links.data?.some((link) => link.product_id === product.id && link.vehicle_id === vehicle.id)} />
                {vehicle.published?.name}{vehicle.is_fixture && " (Demo)"}
              </label>)}
            </fieldset> : <p className="text-sm">Publikasikan armada dahulu.</p>}
            <button className="min-h-11 rounded-lg border px-4 font-semibold" disabled={!published.length}>Simpan kapasitas</button>
          </form>
        </details>)
      )}
    </section>
  </div>;
}
