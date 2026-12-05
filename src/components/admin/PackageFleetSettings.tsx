import { MapPin } from "lucide-react";
import { setPackageFleet } from "@/app/fleet-actions";
import { createClient } from "@/lib/supabase/server";

export async function PackageFleetSettings({ result }: { result?: string }) {
  const db = await createClient();
  const [packages, links, vehicles] = await Promise.all([
    db.from("products").select("id,name,route_name").eq("status","active").eq("is_owner_approved",true).eq("is_sample_data", false).is("fleet_vehicle_id", null).order("name"),
    db.from("fleet_package_vehicles").select("product_id,vehicle_id"),
    db.from("fleet_vehicles").select("id,published,is_fixture").not("published","is",null),
  ]);
  const published = (vehicles.data ?? []).map(v => ({ ...v, published: v.published as { name?: string } | null }));
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Ketersediaan per paket</h2>
      <p className="text-sm">Pilih unit yang bisa melayani tiap paket. Satu unit dapat melayani beberapa paket. Paket tanpa unit terdaftar menunggu konfirmasi manual.</p>
      {result && <p role="status" className="text-sm">{result === "saved" ? "Pilihan unit tersimpan." : "Pilihan unit tidak dapat disimpan."}</p>}
      {packages.error || links.error || vehicles.error ? <p role="alert">Kapasitas paket belum dapat dimuat.</p> : !packages.data?.length ? <p className="rounded-xl border border-dashed p-4 text-sm">Belum ada paket terbit yang bisa dihubungkan dengan armada.</p> : (
        packages.data.map((product) => <details key={product.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
          <summary className="cursor-pointer font-semibold">{product.name}</summary>
          <p className="mt-1 flex items-start gap-1.5 text-sm text-slate-600 dark:text-neutral-300"><MapPin size={15} className="shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />{product.route_name || "Lokasi belum ditentukan"}</p>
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
  );
}
