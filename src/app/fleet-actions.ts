"use server";

import { z } from "zod";
import { requireAdmin, requireOwner } from "@/lib/auth/helpers";
import { readFleetColors } from "@/lib/fleet-color-options";
import { idSchema } from "@/lib/validations/requests";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

const uuid = z.string().uuid();
const details = z.object({
  name: z.string().trim().min(2).max(100), model: z.string().trim().min(2).max(100),
  seats: z.coerce.number().int().min(1).max(20), photo: z.string().trim().min(1).max(500),
  rental_hours: z.coerce.number().int().min(1).max(72), driver_included: z.enum(["yes","no"]).transform(value => value === "yes"),
  description: z.string().trim().min(10).max(2000), facilities: z.string().trim().max(800),
  service_kind: z.enum(["harian", "paket_rute"]).optional(),
  route_name: z.string().trim().max(500).optional(),
  short_description: z.string().trim().max(180).optional(),
  excluded_facilities: z.string().trim().max(800).optional(),
  departure_times: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?:,\s*(?:[01]\d|2[0-3]):[0-5]\d)*$/).max(800).optional(),
  min_booking_hours: z.coerce.number().int().min(0).max(72).optional(),
  gallery: z.string().trim().max(4000).refine(value => value.split(/\r?\n/).filter(Boolean).length <= 4).optional(),
});
function publicationOptions(form: FormData) {
  const schedule = z.object({
    start: z.union([z.literal(""), z.iso.date()]),
    end: z.union([z.literal(""), z.iso.date()]),
    kind: z.enum(["available", "offline", "personal", "maintenance"]),
    note: z.string().max(500),
  }).safeParse({
    start: form.get("schedule_start") ?? "", end: form.get("schedule_end") ?? "",
    kind: form.get("schedule_kind") ?? "available", note: form.get("schedule_note") ?? "",
  });
  if (!schedule.success || (schedule.data.end && !schedule.data.start)) return null;
  return {
    p_colors: form.has("color_selection") ? readFleetColors(form.getAll("colors")) : null,
    p_start: schedule.data.start || null, p_end: schedule.data.end || null,
    p_kind: schedule.data.kind, p_note: schedule.data.note,
  };
}

function disposition(path: string, ok: boolean): never {
  if (ok) {
    revalidatePath("/");
    revalidatePath("/buyer/katalog");
    revalidatePath("/buyer");
    revalidatePath("/owner/armada");
    revalidatePath("/admin/armada");
    revalidatePath("/armada");
    revalidatePath("/sewa", "layout");
    revalidatePath("/admin/produk");
    revalidatePath("/owner/jadwal");
    revalidatePath("/admin/jadwal");
  }
  redirect(path + (ok ? "?result=saved" : "?result=invalid"));
}

export async function saveOwnerVehicle(form: FormData) {
  await requireOwner("/owner/armada");
  const data = Object.fromEntries(form);
  if (!data.service_kind) data.service_kind = String(data.route_name ?? "").trim() ? "paket_rute" : "harian";
  const parsed = details.extend({
    id: z.union([uuid, z.literal("")]),
    owner_base_price: z.coerce.number().int().positive().max(100_000_000),
    operation: z.enum(["draft", "submit", "owner_edit"]),
  }).safeParse(data);
  if (!parsed.success) disposition("/owner/armada", false);
  const { id, operation, ...vehicle } = parsed.data;
  const db = await createClient();
  const options = publicationOptions(form);
  if (!options) disposition("/owner/armada", false);
  const dates = z.array(z.iso.date()).max(31).safeParse(form.getAll("schedule_dates"));
  if (!dates.success) disposition("/owner/armada", false);
  const result = await db.rpc("save_fleet_submission_with_days", {
    p_dates: dates.data,
    p_id: id || null, p_details: vehicle, p_action: operation, p_sale: 0, p_reason: "", ...options,
  });
  disposition("/owner/armada", !result.error);
}

export async function requestOwnerFleetPrice(form: FormData) {
  await requireOwner("/owner/armada");
  const parsed = z.object({ id: uuid, price: z.coerce.number().int().min(1).max(100_000_000) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) disposition("/owner/armada", false);
  const db = await createClient();
  const { error } = await db.rpc("owner_request_fleet_price", { p_id: parsed.data.id, p_price: parsed.data.price });
  disposition("/owner/armada", !error);
}

export async function reviewFleetVehicle(form: FormData) {
  await requireAdmin();
  const input = Object.fromEntries(form);
  if (!input.service_kind) input.service_kind = String(input.route_name ?? "").trim() ? "paket_rute" : "harian";
  const parsed = z.object({ id: uuid, operation: z.enum(["approve", "edit", "reject", "deactivate"]),
    reason: z.string().trim().max(500),
  }).safeParse(input);
  if (!parsed.success) disposition("/admin/armada", false);
  const { id, operation, reason } = parsed.data;
  const approval = operation === "approve" || operation === "edit";
  const salePrice = z.coerce.number().int().positive().max(100_000_000).safeParse(input.sale_price);
  const vehicle = details.safeParse(input);
  if ((approval && (!vehicle.success || !salePrice.success)) || (operation === "reject" && !reason)) disposition("/admin/armada", false);
  const db = await createClient();
  const options = publicationOptions(form);
  if (approval && !options) disposition("/admin/armada", false);
  const result = await db.rpc("save_fleet_submission", {
    ...(options ?? { p_colors: null, p_start: null, p_end: null, p_kind: "available", p_note: "" }),
    p_id: id, p_details: vehicle.success ? vehicle.data : {}, p_action: operation, p_sale: salePrice.data ?? 0, p_reason: reason,
  });
  disposition("/admin/armada", !result.error);
}

export async function saveVehicleCalendar(form: FormData) {
  const parsed = z.object({
    catalogId: idSchema, start: z.iso.date(), end: z.iso.date(),
    kind: z.enum(["available", "offline", "personal", "maintenance"]), note: z.string().max(500),
    portal: z.enum(["admin", "owner"]), month: z.string().regex(/^20[0-9]{2}-(0[1-9]|1[0-2])$/),
  }).safeParse(Object.fromEntries(form));
  if (!parsed.success) redirect("/owner/jadwal?result=invalid");
  const v = parsed.data;
  const user = v.portal === "admin" ? await requireAdmin() : await requireOwner("/owner/jadwal");
  const inline = v.portal === "owner" && form.get("inline") === "1";
  const path = inline ? "/owner/armada?catalogId=" + v.catalogId + "&month=" + v.month : "/" + v.portal + "/jadwal?catalogId=" + v.catalogId + "&month=" + v.month;
  const db = await createClient();
  const { data: catalog, error: catalogError } = await db.from("products").select("fleet_vehicle_id")
    .eq("id", v.catalogId).eq("status", "active").eq("is_owner_approved", true).eq("is_sample_data", false).maybeSingle();
  if (catalogError || !catalog?.fleet_vehicle_id) redirect(path + "&result=invalid");
  const fleet = db.from("fleet_vehicles").select("id").eq("id", catalog.fleet_vehicle_id).not("published", "is", null);
  if (v.portal === "owner") fleet.eq("owner_id", user.id);
  const { data: vehicle, error: vehicleError } = await fleet.maybeSingle();
  if (vehicleError || !vehicle) redirect(path + "&result=invalid");

  const dates = z.array(z.iso.date()).max(31).safeParse(form.getAll("dates"));
  if (!dates.success || dates.data.some(date => !date.startsWith(v.month + "-"))) redirect(path + "&result=invalid");
  const { error } = dates.data.length
    ? await db.rpc("set_fleet_selected_days", { p_id: vehicle.id, p_dates: dates.data, p_kind: v.kind, p_note: v.note })
    : await db.rpc("set_fleet_calendar_days", { p_id: vehicle.id, p_start: v.start, p_end: v.end, p_kind: v.kind, p_note: v.note });
  if (!error) {
    revalidatePath("/armada");
    revalidatePath("/sewa", "layout");
    revalidatePath("/admin/jadwal");
    revalidatePath("/owner/jadwal");
    revalidatePath("/admin/jadwal");
  }
  const result = error?.message === "Vehicle already reserved" ? "booked" : error ? "invalid" : "saved";
  revalidatePath("/owner/armada");
  redirect(path + "&result=" + result + (inline ? "#jadwal-armada" : ""));
}

export async function updateAssignedFleet(form: FormData) {
  const id = uuid.safeParse(form.get("id"));
  const operation = form.get("operation");
  if (!id.success) redirect("/admin/pesanan?fleet=invalid");
  const db = await createClient();
  const date = z.iso.date().safeParse(form.get("date"));
  const time = z.string().regex(/^([01][0-9]|2[0-3]):[0-5][0-9]$/).safeParse(form.get("time"));
  const reason = z.string().trim().min(1).max(500).safeParse(form.get("reason"));
  if (operation !== "reschedule" || !date.success || !time.success || !reason.success) redirect("/admin/pesanan?fleet=invalid");
  const { error } = await db.rpc("admin_reschedule_fleet_booking", { p_id: id.data, p_date: date.data, p_time: time.data, p_reason: reason.data });
  revalidatePath("/admin/jadwal");
  revalidatePath("/pesanan", "layout");
  redirect("/admin/pesanan?fleet=" + (error ? "invalid" : "saved"));
}

export async function handleBookingCancellation(form: FormData) {
  const data = z.object({ id: uuid, reason: z.string().trim().min(1).max(1000),
    operation: z.enum(["request","approve","reject"]), code:z.string().regex(/^TRP-[0-9]{8}-[A-Z0-9]{10}$/),
  }).safeParse(Object.fromEntries(form));
  if (!data.success) redirect("/pesanan");
  const { id, operation, reason, code } = data.data;
  const db = await createClient();
  const result = operation === "request" ? await db.rpc("request_booking_cancellation",{p_id:id,p_reason:reason})
    : await db.rpc("review_booking_cancellation",{p_id:id,p_approve:operation==="approve",p_note:reason});
  revalidatePath("/admin/pesanan");
  revalidatePath("/pesanan", "layout");
  revalidatePath("/buyer/pesanan");
  redirect((operation==="request"?"/pesanan/"+code:"/admin/pesanan")+"?cancel="+(result.error?"invalid":"saved"));
}

export async function handleSandboxRefund(form: FormData) {
  const data = z.object({ attempt:uuid,key:uuid,amount:z.coerce.number().int().positive().max(100000000),reason:z.string().trim().min(1).max(1000),close:z.literal("yes").optional() }).safeParse(Object.fromEntries(form));
  if (!data.success || midtransIsLive()) redirect("/admin/pesanan?refund=invalid");
  const a = data.data;
  const db = await createClient();
  const result = await db.rpc("record_sandbox_booking_refund", {p_attempt:a.attempt,p_amount:a.amount,p_reason:a.reason,p_key:a.key,p_close:a.close==="yes"});
  revalidatePath("/admin/laporan");
  revalidatePath("/pesanan", "layout");
  redirect("/admin/pesanan?refund="+(result.error?"invalid":"saved"));
}

export async function extendBalanceDeadline(form: FormData) {
  const data = z.object({
    id: uuid,
    date: z.iso.date(),
    time: z.string().regex(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/),
    reason: z.string().trim().min(1).max(500),
  }).safeParse(Object.fromEntries(form));
  if (!data.success) redirect("/admin/pesanan?deadline=invalid");
  const { id, date, time, reason } = data.data;
  const db = await createClient();
  const { error } = await db.rpc("admin_extend_balance_deadline", {
    p_id: id,
    p_until: new Date(date + "T" + time + ":00+07:00").toISOString(),
    p_reason: reason,
  });
  revalidatePath("/pesanan", "layout");
  redirect("/admin/pesanan?deadline=" + (error ? "invalid" : "saved"));
}
