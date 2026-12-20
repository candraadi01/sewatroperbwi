import { z } from "zod";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import { assertSameOrigin, readJson, errorResponse, RequestError } from "@/lib/security/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("buyer")) throw new RequestError("Akses Buyer diperlukan.", 403);
    const parsed = z.object({ id: idSchema, accept: z.boolean() }).strict().safeParse(await readJson(request));
    if (!parsed.success) throw new RequestError("Data tanggapan tidak valid.");
    const db = await createClient();
    const { error } = await db.rpc("buyer_respond_booking_alternative", { p_offer: parsed.data.id, p_accept: parsed.data.accept });
    if (error) throw new RequestError("Tawaran tidak dapat diproses. Jadwal mungkin sudah terisi atau tawaran telah berakhir. Hubungi Admin.", 409);
    revalidatePath("/admin/pesanan");
    revalidatePath("/buyer/pesanan");
    revalidatePath("/pesanan", "layout");
    return NextResponse.json({ success: true });
  } catch (error) { return errorResponse(error); }
}
