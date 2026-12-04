import { requireOwner } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { FleetForms, type FleetVehicle } from "@/components/fleet/FleetForms";

export default async function ArmadaPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  await requireOwner();
  const db = await createClient();
  const { data, error } = await db.from("fleet_vehicles").select("id,draft,published,publication_status,rejection_reason,is_fixture").order("updated_at", { ascending: false }).overrideTypes<FleetVehicle[], { merge: false }>();
  if (error) return <p className="notice-error">Daftar armada belum dapat dimuat.</p>;
  const { result } = await searchParams;
  return <FleetForms vehicles={data ?? []} result={result} />;
}
