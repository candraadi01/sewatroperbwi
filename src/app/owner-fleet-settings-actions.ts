"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import { getFleetColorSettings } from "@/lib/services/fleet-colors";
import { fleetColorNamePattern, fleetSwatchPattern, maxCustomFleetColors, readFleetColors } from "@/lib/fleet-color-options";

const monthSchema = z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/);

async function ownedVehicle(vehicleId: string) {
  const owner = await requireOwner("/owner/armada");
  const id = idSchema.safeParse(vehicleId);
  if (!id.success) return null;
  const db = await createClient();
  const { data: vehicle } = await db.from("fleet_vehicles").select("id,published")
    .eq("id", id.data).eq("owner_id", owner.id).maybeSingle();
  return vehicle ? { db, vehicle } : null;
}

export async function loadOwnerFleetSettings(vehicleId: string, month: string) {
  const owned = await ownedVehicle(vehicleId);
  if (!owned || !monthSchema.safeParse(month).success) return null;
  const { db, vehicle } = owned;
  const [year, number] = month.split("-").map(Number);
  const last = month + "-" + new Date(Date.UTC(year,number,0)).getUTCDate();
  const [colors, productResult, calendarResult] = await Promise.all([
    getFleetColorSettings({kind:"armada",id:vehicle.id}).catch(() => null),
    db.from("products").select("id").eq("fleet_vehicle_id",vehicle.id).eq("status","active").eq("is_sample_data",false).maybeSingle(),
    db.from("fleet_calendar_days").select("service_date,kind,note").eq("vehicle_id",vehicle.id).gte("service_date",month+"-01").lte("service_date",last),
  ]);
  const product = productResult.data;
  const areas = product ? await db.from("pickup_zones").select("id,name,description,additional_cost")
    .eq("product_id",product.id).eq("is_active",true).order("sort_order").order("name") : null;
  return { colors, productId:product?.id ?? null, days:calendarResult.error ? null : calendarResult.data ?? [],
    areas:areas?.error || productResult.error ? null : areas?.data ?? [], published:!!vehicle.published };
}

export async function saveOwnerColorSettings(vehicleId: string, form: FormData) {
  const owned = await ownedVehicle(vehicleId);
  if (!owned) return "error";
  const settings = await getFleetColorSettings({kind:"armada",id:owned.vehicle.id}).catch(() => null);
  if (!settings) return "error";
  const chosen = readFleetColors(form.getAll("colors")).filter(name => settings.options.some(option => option.name === name));
  const name = String(form.get("newColor") ?? "").trim().replace(/\s+/g," ");
  const swatch = String(form.get("swatch") ?? "");
  if (name && (!fleetColorNamePattern.test(name) || !fleetSwatchPattern.test(swatch) || settings.custom.length >= maxCustomFleetColors || settings.options.some(color => color.name.toLowerCase() === name.toLowerCase()))) return "invalid";
  const { error } = name
    ? await owned.db.rpc("owner_add_fleet_color",{p_vehicle:owned.vehicle.id,p_colors:chosen,p_name:name,p_swatch:swatch})
    : await owned.db.rpc("owner_set_fleet_colors",{p_vehicle:owned.vehicle.id,p_colors:chosen});
  if (error) return "error";
  revalidatePath("/sewa/armada-"+vehicleId);
  revalidatePath("/owner/armada");
  return "saved";
}

export async function saveOwnerPickupSettings(vehicleId: string, form: FormData) {
  const owned = await ownedVehicle(vehicleId);
  if (!owned?.vehicle.published) return "error";
  const parsed = z.object({id:idSchema.optional(),operation:z.enum(["save","remove"]),
    name:z.string().trim().max(100),description:z.string().trim().max(400),additional_cost:z.coerce.number().int().min(0).max(100_000_000),
  }).safeParse({id:form.get("id")||undefined,operation:form.get("operation"),name:form.get("name")??"",description:form.get("description")??"",additional_cost:form.get("additional_cost")??0});
  if (!parsed.success) return "error";
  const {db,vehicle}=owned;
  const {data:product}=await db.from("products").select("id").eq("fleet_vehicle_id",vehicle.id).eq("status","active").eq("is_sample_data",false).maybeSingle();
  if (!product) return "error";
  const v=parsed.data;
  const {error}=await db.rpc("owner_save_pickup_area",{p_product:product.id,p_id:v.id??null,p_operation:v.operation,p_name:v.name,p_description:v.description,p_cost:v.additional_cost});
  if(error) return "error";
  revalidatePath("/sewa/armada-"+vehicleId);
  revalidatePath("/admin/penjemputan");
  revalidatePath("/owner/armada");
  return "saved";
}

export async function saveOwnerSelectedDays(vehicleId:string,month:string,form:FormData) {
  const owned=await ownedVehicle(vehicleId);
  const dates=z.array(z.iso.date()).min(1).max(31).safeParse(form.getAll("dates"));
  const kind=z.enum(["available","offline","personal","maintenance"]).safeParse(form.get("kind"));
  const note=z.string().max(500).safeParse(form.get("note"));
  if(!owned||!monthSchema.safeParse(month).success||!dates.success||!kind.success||!note.success||dates.data.some(date=>!date.startsWith(month+"-"))) return "error";
  const {error}=await owned.db.rpc("set_fleet_selected_days",{p_id:owned.vehicle.id,p_dates:dates.data,p_kind:kind.data,p_note:note.data});
  if(error) return error.message === "Vehicle already reserved" ? "booked" : "error";
  revalidatePath("/owner/armada");
  revalidatePath("/owner/jadwal");
  revalidatePath("/admin/jadwal");
  revalidatePath("/sewa","layout");
  revalidatePath("/armada");
  return "saved";
}
