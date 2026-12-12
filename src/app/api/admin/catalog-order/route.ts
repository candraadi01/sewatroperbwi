import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth/helpers";
import { assertSameOrigin, errorResponse, readJson, RequestError } from "@/lib/security/http";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";

export async function GET() {
  try {
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) throw new RequestError("Akses Admin diperlukan.", 403);
    const db = await createClient();
    const { data, error, count } = await db.from("products").select("id,name", { count: "exact" })
      .eq("status", "active").is("fleet_vehicle_id", null).order("sort_order").order("name").order("id");
    if (error || !data || data.length !== count) throw new RequestError("Daftar urutan belum dapat dimuat lengkap.", 409);
    return NextResponse.json({ packages: data });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) throw new RequestError("Akses Admin diperlukan.", 403);
    const input = z.object({ id: idSchema, position: z.number().int().positive().max(1000) }).strict()
      .safeParse(await readJson(request, 1000));
    if (!input.success) throw new RequestError("Pilih paket dan posisi yang valid.", 400);
    const db = await createClient();
    const { error } = await db.rpc("move_admin_catalog_product", {
      p_id: input.data.id,
      p_position: input.data.position,
    });
    if (error) throw new RequestError(
      error.code === "PGRST202" ? "Pengurutan memerlukan pembaruan database katalog."
        : "Urutan belum tersimpan. Muat ulang daftar dan coba lagi.", 409,
    );
    revalidatePath("/", "layout");
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
