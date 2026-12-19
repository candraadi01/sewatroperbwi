import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { requireOwner } from "@/lib/auth/helpers";
import { FleetSchedulePage, type CatalogScheduleSearch } from "@/components/fleet/FleetSchedulePage";

export const metadata = { title: "Jadwal Katalog | Portal Pemilik" };

export default async function JadwalPage({ searchParams }: { searchParams: Promise<CatalogScheduleSearch> }) {
  const owner = await requireOwner("/owner/jadwal");
  return <div className="mx-auto max-w-6xl space-y-4 sm:space-y-5">
    <header>
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl"><LocalizedText text={"Jadwal Katalog"} /></h1>
      <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300"><LocalizedText text={"Atur hari yang bisa dipesan untuk setiap armada."} /></p>
    </header>
    <FleetSchedulePage ownerId={owner.id} search={await searchParams} />
  </div>;
}
