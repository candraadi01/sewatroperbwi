export const metadata = {
  title: "Jadwal & Ketersediaan Booking | Portal Pemilik Sewa Trooper BWI",
  description: "Kelola tanggal buka/tutup dan kuota armada Jeep Trooper Banyuwangi.",
};

import { requireOwner } from "@/lib/auth/helpers";
import { FleetSchedulePage } from "@/components/fleet/FleetSchedulePage";

export default async function JadwalPage({ searchParams }: { searchParams: Promise<{ vehicle?: string; month?: string; result?: string }> }) {
  await requireOwner();
  const search=await searchParams;
  return <FleetSchedulePage portal="owner" search={search} />;
}
