import { NextResponse } from "next/server";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { getAuthUser, readAuthUser } from "@/lib/auth/helpers";
import { assertSameOrigin, errorResponse, RequestError } from "@/lib/security/http";

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    if (!await getAuthUser()) throw new RequestError("Silakan masuk terlebih dahulu.", 401);
    const db = await createClient();
    const { data: { user }, error } = await db.auth.getUser();
    if (error || !user) throw new RequestError("Silakan masuk terlebih dahulu.", 401);
    const account = await readAuthUser(db, user);
    if (!account || !user.email || !user.email_confirmed_at) throw new RequestError("Akun harus aktif dan email sudah terverifikasi.", 403);
    if (account.roles.includes("owner") || account.roles.includes("admin")) return NextResponse.json({ success: true });
    const admin = await createAdminClient();
    const { error: saveError } = await admin.from("user_roles").upsert({ user_id: account.id, role: "owner", assigned_by: account.id }, { onConflict: "user_id,role", ignoreDuplicates: true });
    if (saveError) throw new RequestError("Pendaftaran mitra belum dapat diproses. Coba lagi.", 503);
    return NextResponse.json({ success: true });
  } catch (error) { return errorResponse(error); }
}
