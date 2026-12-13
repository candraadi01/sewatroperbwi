import { z } from "zod";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth/helpers";
import { createAdminClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import {
  assertSameOrigin,
  readJson,
  errorResponse,
  RequestError,
} from "@/lib/security/http";

const payoutActionSchema = z
  .object({
    id: idSchema,
    action: z.enum(["approve", "reject", "transfer"]),
    adminNotes: z.string().trim().max(1000).default(""),
    transferProofUrl: z.string().trim().max(2000).default(""),
  })
  .strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) {
      throw new RequestError("Akses admin diperlukan.", 403);
    }

    const parsed = payoutActionSchema.safeParse(await readJson(request));
    if (!parsed.success) {
      throw new RequestError("Data permohonan penarikan tidak valid.", 400);
    }

    const { id, action, adminNotes, transferProofUrl } = parsed.data;
    const live = midtransIsLive();
    if (action === "reject" && !adminNotes) {
      throw new RequestError("Masukkan alasan penolakan.", 400);
    }
    if (live && action === "transfer" && (!transferProofUrl.startsWith("https://") || !z.url().safeParse(transferProofUrl).success)) {
      throw new RequestError("Masukkan tautan bukti transfer HTTPS yang valid.", 400);
    }
    const db = await createAdminClient();
    const { data: newStatus, error } = await db.rpc("admin_transition_fleet_payout", {
      p_admin: user.id, p_id: id, p_mode: live ? "production" : "sandbox",
      p_action: action, p_reason: adminNotes, p_proof: transferProofUrl,
    });
    if (error) throw new RequestError("Perubahan status ditolak. Periksa status, mode, atau riwayat rekonsiliasi.", 409);

    revalidatePath("/admin/penarikan");
    revalidatePath("/owner/tarik-dana");
    revalidatePath("/owner");

    return NextResponse.json({ success: true, status: newStatus });
  } catch (e) {
    return errorResponse(e);
  }
}
