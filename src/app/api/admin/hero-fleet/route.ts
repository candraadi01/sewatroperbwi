import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth/helpers";
import { heroFleetSchema, heroFleetSettingKey } from "@/lib/hero-fleet";
import { assertSameOrigin, errorResponse, readJson, RequestError } from "@/lib/security/http";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) throw new RequestError("Akses Admin diperlukan.", 403);
    const input = heroFleetSchema.safeParse(await readJson(request, 8192));
    if (!input.success) throw new RequestError("Periksa nama, warna, dan foto untuk keempat Jeep.", 400);

    const db = await createClient();
    const { error } = await db.from("site_settings").upsert({
      key: heroFleetSettingKey,
      value: input.data,
      category: "appearance",
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    }, { onConflict: "key" });
    if (error) throw new RequestError("Pengaturan Jeep belum dapat disimpan.", 409);
    revalidatePath("/");
    revalidatePath("/admin/pengaturan/animasi-jeep");
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
