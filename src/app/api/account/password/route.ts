import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth/helpers";
import { assertSameOrigin, errorResponse, readJson, RequestError } from "@/lib/security/http";
import { rateLimit } from "@/lib/security/rate-limit";
import { createPublicClient } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";

const passwordChange = z.object({
  currentPassword: z.string().min(1).max(512),
  newPassword: z.string().min(8).max(72)
    .refine((value) => new TextEncoder().encode(value).length <= 72 && value.trim().length >= 8),
}).strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.email) throw new RequestError("Masuk kembali untuk mengganti kata sandi.", 401);

    const input = passwordChange.safeParse(await readJson(request, 4096));
    if (!input.success) throw new RequestError("Isi kata sandi saat ini dan gunakan minimal 8 karakter untuk sandi baru.");
    const { currentPassword, newPassword } = input.data;
    if (currentPassword === newPassword) throw new RequestError("Kata sandi baru harus berbeda.");

    await rateLimit("auth:password-change:" + user.id, 5, 300);

    // Supabase may ignore current_password if the project setting is off.
    // Verify it in a separate session so the portal keeps its original session.
    const verifier = createPublicClient();
    const { data: verified, error: verifyError } = await verifier.auth.signInWithPassword({
      email: user.email, password: currentPassword,
    });
    if (verified.session) await verifier.auth.signOut({ scope: "local" });
    if (verifyError?.status === 429) throw new RequestError("Terlalu banyak percobaan. Coba lagi nanti.", 429);
    if (verifyError && (!verifyError.status || verifyError.status >= 500))
      throw new RequestError("Verifikasi belum tersedia. Coba lagi nanti.", 503);
    if (verifyError || verified.user?.id !== user.id || !verified.session)
      throw new RequestError("Kata sandi saat ini tidak cocok.", 403);

    const db = await createClient();
    const { error } = await db.auth.updateUser({ password: newPassword, current_password: currentPassword });
    if (error?.code === "reauthentication_needed" || error?.code === "insufficient_aal")
      throw new RequestError("Verifikasi sesi diperlukan. Masuk kembali, lalu coba lagi.", 401);
    if (error?.code === "weak_password")
      throw new RequestError("Kata sandi baru belum memenuhi syarat keamanan akun.");
    if (error?.code === "same_password") throw new RequestError("Kata sandi baru harus berbeda.");
    if (error?.code === "current_password_mismatch") throw new RequestError("Kata sandi saat ini tidak cocok.", 403);
    if (error) throw new RequestError("Kata sandi belum dapat diganti. Coba lagi.", 409);

    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}
