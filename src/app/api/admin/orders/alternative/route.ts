import { z } from "zod";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import { assertSameOrigin, readJson, errorResponse, RequestError } from "@/lib/security/http";

const schedule = z.object({ id: idSchema, date: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) });
const command = z.discriminatedUnion("operation", [
  schedule.extend({ operation: z.literal("search") }).strict(),
  schedule.extend({ operation: z.literal("offer"), vehicles: z.array(idSchema).min(1).max(10), reason: z.string().trim().min(1).max(1000), hours: z.number().int().min(1).max(720) }).strict(),
]);
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) throw new RequestError("Akses admin diperlukan.", 403);
    const parsed = command.safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError("Data tawaran tidak valid.");
    const p = parsed.data;
    const db = await createClient();
    const args = { p_id: p.id, p_date: p.date, p_time: p.time };
    if (p.operation === "search") {
      const { data, error } = await db.rpc("admin_booking_alternative_candidates", args);
      if (error) throw new RequestError("Ketersediaan belum dapat diperiksa.", 409);
      return NextResponse.json({ vehicles: data ?? [] });
    }
    const { error } = await db.rpc("admin_offer_booking_alternative", { ...args, p_vehicles: p.vehicles, p_reason: p.reason, p_hours: p.hours });
    if (error) throw new RequestError("Tawaran gagal. Periksa jadwal, kapasitas, dan tarif armada.", 409);
    revalidatePath("/admin/pesanan");
    revalidatePath("/pesanan", "layout");
    return NextResponse.json({ success: true });
  } catch (error) { return errorResponse(error); }
}
