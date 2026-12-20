import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";

export async function getAdminFleetOwnership() {
  await requireAdmin();
  const db = await createClient();
  const { data, error } = await db.from("fleet_vehicles")
    .select("id,owner_id,is_fixture,publication_status,published").order("id");
  if (error) throw new Error("Daftar pemilik armada belum dapat dimuat.");
  const vehicles = data ?? [];
  const ownerIds = [...new Set(vehicles.map(vehicle => vehicle.owner_id))];
  const profiles = ownerIds.length ? await db.from("profiles").select("id,full_name,email,account_status").in("id",ownerIds) : null;
  if (profiles?.error) throw new Error("Identitas pemilik belum dapat dimuat.");
  const roles=ownerIds.length ? await db.from("user_roles").select("user_id").eq("role","owner").in("user_id",ownerIds) : null;
  if(roles?.error)throw new Error("Hak akses pemilik belum dapat dimuat.");
  const activeRoles=new Set((roles?.data??[]).map(role=>role.user_id));
  const owners = new Map((profiles?.data ?? []).map(owner => [owner.id,{...owner,canPublish:owner.account_status==="active"&&activeRoles.has(owner.id)}]));
  const {data:products,error:productError}=await db.from("products").select("id,fleet_vehicle_id,status,is_owner_approved,is_sample_data").not("fleet_vehicle_id","is",null);
  if(productError)throw new Error("Status katalog belum dapat dimuat.");
  const publications=new Map((products??[]).map(product=>[product.fleet_vehicle_id,product]));
  return { vehicles, owners, publications };
}
