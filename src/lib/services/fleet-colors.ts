import { readFleetColorSettings } from "@/lib/fleet-color-options";
import { createPublicClient } from "@/lib/supabase/public";
import { idSchema } from "@/lib/validations/requests";

export type FleetColorTarget = { kind: "paket" | "armada"; id: string };

export function fleetColorTarget(product: { id: string; fleet_vehicle_id?: string | null }): FleetColorTarget {
  const vehicle = idSchema.safeParse(product.fleet_vehicle_id);
  return vehicle.success ? { kind: "armada", id: vehicle.data } : { kind: "paket", id: product.id };
}

export function fleetColorSettingKey({ kind, id }: FleetColorTarget) {
  return `fleet_colors:${kind}:${id.toLowerCase()}`;
}

export async function getFleetColorSettings(target: FleetColorTarget) {
  const db = createPublicClient();
  const { data, error } = await db.from("site_settings").select("value")
    .eq("key", fleetColorSettingKey(target)).maybeSingle();
  if (error) throw new Error("Pengaturan warna armada belum dapat dimuat.");
  return readFleetColorSettings(data ? data.value : ["putih", "hijau"]);
}

export async function getFleetColors(target: FleetColorTarget) {
  return (await getFleetColorSettings(target)).available;
}
