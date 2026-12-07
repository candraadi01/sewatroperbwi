import { TourOperations } from "@/components/admin/TourOperations";
import { requireAdmin } from "@/lib/auth/helpers";
import { FleetSchedulePage, type CatalogScheduleSearch } from "@/components/fleet/FleetSchedulePage";

export const metadata = { title: "Jadwal Katalog | Admin" };

export default async function JadwalPage({ searchParams }: {
  searchParams: Promise<CatalogScheduleSearch>;
}) {
  await requireAdmin();
  const search = await searchParams;
  return <TourOperations active="jadwal"><FleetSchedulePage search={search} /></TourOperations>;
}
