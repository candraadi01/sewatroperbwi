import { requireOwner } from "@/lib/auth/helpers";
import { FleetSchedulePage, type CatalogScheduleSearch } from "@/components/fleet/FleetSchedulePage";

export const metadata = { title: "Jadwal Katalog | Portal Pemilik" };

export default async function JadwalPage({ searchParams }: { searchParams: Promise<CatalogScheduleSearch> }) {
  const owner = await requireOwner("/owner/jadwal");
  return <div className="space-y-4">
    <header>
      <h1 className="heading-1">Jadwal Katalog</h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">Pilih publikasi Anda untuk mengatur tanggal yang bisa dipesan.</p>
    </header>
    <FleetSchedulePage ownerId={owner.id} search={await searchParams} />
  </div>;
}
