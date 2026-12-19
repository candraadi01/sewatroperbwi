import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { FleetForms, type FleetVehicle } from "@/components/fleet/FleetForms";

export default async function ArmadaPage({ searchParams }: { searchParams: Promise<{ result?: string }> }) {
  await requireAdmin();
  const db = await createClient();
  const { data, error } = await db.from("fleet_vehicles")
    .select("id,owner_id,draft,published,publication_status,rejection_reason,is_fixture,updated_at")
    .order("updated_at", { ascending: false })
    .overrideTypes<Array<FleetVehicle & { owner_id: string; updated_at: string }>, { merge: false }>();
  if (error) return <p role="alert" className="notice-error"><LocalizedText text={"Daftar pengajuan armada belum dapat dimuat."} /></p>;
  const vehicles = data ?? [];
  const ownerIds = [...new Set(vehicles.map((vehicle) => vehicle.owner_id))];
  const owners = ownerIds.length ? await db.from("profiles").select("id,full_name").in("id", ownerIds) : null;
  const ownerNames = new Map(owners?.data?.map((owner) => [owner.id, owner.full_name]) ?? []);
  const { result } = await searchParams;
  return <FleetForms admin result={result} vehicles={vehicles.map((vehicle) => ({ ...vehicle, ownerName: ownerNames.get(vehicle.owner_id) }))} />;
}
