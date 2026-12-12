import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { dateSchema, idSchema } from "@/lib/validations/requests";
import { assertSameOrigin, readJson, errorResponse } from "@/lib/security/http";
import { bulkSetDateAvailability, updateProductDepartureSettings } from "@/lib/services/schedule";

export const dynamic = "force-dynamic";

const departure = z.object({
  action: z.literal("update_departure_time"),
  productId: idSchema,
  defaultStartTime: z.string().max(500).transform((value) => value.split(",").map((time) => time.trim()))
    .pipe(z.array(z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)).min(1))
    .transform((times) => [...new Set(times)].sort().join(", ")),
}).strict();
const schedule = z.object({
  productId: idSchema,
  date: dateSchema.optional(),
  dates: z.array(dateSchema).min(1).max(90).optional(),
  isAvailable: z.boolean(),
  reason: z.string().trim().max(500).optional(),
  maxUnits: z.number().int().min(1).max(50).optional(),
}).strict().refine((value) => Boolean(value.date) !== Boolean(value.dates));

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("admin"))
      return NextResponse.json({ success: false, error: "Hanya Admin yang dapat mengatur jadwal paket." }, { status: 403 });
    const parsed = z.union([departure, schedule]).safeParse(await readJson(request));
    if (!parsed.success)
      return NextResponse.json({ success: false, error: "Pilih paket yang valid dan periksa tanggal, kuota, atau jam." }, { status: 400 });
    const payload = parsed.data;
    const db = await createClient();
    const { data: product, error } = await db.from("products").select("id").eq("id", payload.productId)
      .eq("status", "active").eq("is_owner_approved", true).eq("is_sample_data", false)
      .is("fleet_vehicle_id", null).maybeSingle();
    if (error) throw error;
    if (!product)
      return NextResponse.json({ success: false, error: "Paket terbit tidak ditemukan." }, { status: 404 });
    if ("action" in payload) {
      const result = await updateProductDepartureSettings(payload.productId, payload.defaultStartTime);
      revalidatePath("/sewa/[slug]", "page");
      revalidatePath("/admin/produk");
      revalidatePath("/admin/jadwal");
      return NextResponse.json(result);
    }

    const dates = [...new Set(payload.dates ?? (payload.date ? [payload.date] : []))];
    const res = await bulkSetDateAvailability({ ...payload, dates });
    return NextResponse.json({ success: true, message: "Jadwal paket diperbarui untuk " + res.count + " tanggal." });
  } catch (error) {
    return errorResponse(error);
  }
}
