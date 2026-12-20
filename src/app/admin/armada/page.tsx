import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { FleetOwnerFilter } from "@/components/admin/FleetOwnerFilter";
import { getAdminFleetOwnership } from "@/lib/services/admin-fleet-ownership";
import { FleetForms, type FleetVehicle } from "@/components/fleet/FleetForms";

export default async function ArmadaPage({ searchParams }: { searchParams: Promise<{ result?: string; owner?: string }> }) {
  await requireAdmin();
  const db = await createClient();
  const { data, error } = await db.from("fleet_vehicles")
    .select("id,owner_id,draft,published,publication_status,rejection_reason,is_fixture,updated_at")
    .order("updated_at", { ascending: false })
    .overrideTypes<Array<FleetVehicle & { owner_id: string; updated_at: string }>, { merge: false }>();
  if (error) return <p role="alert" className="notice-error"><LocalizedText text={"Daftar pengajuan armada belum dapat dimuat."} /></p>;
  const ownership = await getAdminFleetOwnership().catch(() => null);
  if (!ownership) return <p role="alert" className="notice-error"><LocalizedText text="Identitas pemilik belum dapat dimuat."/></p>;
  const { result, owner } = await searchParams;
  const selected = owner && ownership.owners.has(owner) ? owner : "";
  const vehicles = (data ?? []).filter(vehicle => !selected || vehicle.owner_id === selected);
  return <FleetForms admin result={result}
    ownerFilter={<FleetOwnerFilter owners={ownership.owners} selected={selected} action="/admin/armada"/>}
    vehicles={vehicles.map(vehicle => {
      const profile=ownership.owners.get(vehicle.owner_id);
      const catalog=ownership.publications.get(vehicle.id);
      return {...vehicle,ownerName:profile?.full_name,ownerEmail:profile?.email,ownerActive:profile?.canPublish===true,catalogReady:catalog?.status==="active" && catalog.is_owner_approved && !catalog.is_sample_data};
    })}/>;
}