import { TourOperations } from "@/components/admin/TourOperations";
import { PackageFleetSettings } from "@/components/admin/PackageFleetSettings";
import { requireAdmin } from "@/lib/auth/helpers";
import { FleetSchedulePage, type CatalogScheduleSearch } from "@/components/fleet/FleetSchedulePage";

export const metadata = { title: "Jadwal Katalog | Admin" };

export default async function JadwalPage({ searchParams }: {
  searchParams: Promise<CatalogScheduleSearch & { view?: string }>;
}) {
  await requireAdmin();
  const search = await searchParams;
  if (search.view === "kapasitas")
    return <TourOperations active="kapasitas"><PackageFleetSettings result={search.result} /></TourOperations>;

  return <TourOperations active="jadwal"><FleetSchedulePage search={search} /></TourOperations>;
}
