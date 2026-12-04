import { ScheduleCalendarManager } from "@/components/admin/ScheduleCalendarManager";

export const metadata = {
  title: "Jadwal & Ketersediaan Booking | Admin Panel Sewa Trooper BWI",
  description: "Kelola tanggal buka/tutup dan ketersediaan armada Trooper Banyuwangi.",
};

import { requireAdmin } from "@/lib/auth/helpers";
import { FleetSchedulePage } from "@/components/fleet/FleetSchedulePage";

export default async function JadwalPage({ searchParams }: { searchParams: Promise<{ vehicle?: string; month?: string; result?: string; legacy?: string }> }) {
  await requireAdmin();
  const search=await searchParams;
  if (search.legacy==="1") return <ScheduleCalendarManager portalType="admin" />;
  return <FleetSchedulePage portal="admin" search={search} />;
}
