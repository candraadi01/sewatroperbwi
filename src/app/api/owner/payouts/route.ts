import { z } from "zod";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth/helpers";
import { createClient, createAdminClient } from "@/lib/supabase/server";
import { isOwnerAccountNumber, normalizeOwnerAccountNumber } from "@/lib/owner-payout-account";
import {
  assertSameOrigin,
  readJson,
  errorResponse,
  RequestError,
} from "@/lib/security/http";

const createPayoutSchema = z
  .object({
    requestKey: z.string().uuid(),
    amount: z.number().int().min(100000, "Minimal penarikan adalah Rp 100.000"),
    bankName: z.string().trim().min(2, "Nama bank diperlukan").max(50),
    accountNumber: z.string().max(50).transform(normalizeOwnerAccountNumber)
      .refine(isOwnerAccountNumber, "Masukkan nomor rekening yang valid, 4 sampai 35 digit."),
    accountHolder: z.string().trim().min(2, "Nama pemilik rekening diperlukan").max(100),
  })
  .strict();

export async function GET() {
  try {
    const user = await getAuthUser();
    if (!user || !user.roles.includes("owner")) {
      throw new RequestError("Akses pemilik armada diperlukan.", 403);
    }

    const db = await createClient();
    const { data: requests, error } = await db
      .from("payout_requests")
      .select("*")
      .eq("owner_id", user.id)
      .order("requested_at", { ascending: false });

    if (error) {
      throw new RequestError(`Gagal memuat riwayat penarikan: ${error.message}`, 500);
    }

    return NextResponse.json(requests || []);
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user || !user.roles.includes("owner")) {
      throw new RequestError("Akses pemilik armada diperlukan.", 403);
    }

    const body = await readJson(request);
    const parsed = createPayoutSchema.safeParse(body);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join(", ");
      throw new RequestError(msg || "Data penarikan dana tidak valid.", 400);
    }

    const { amount, bankName, accountNumber, accountHolder, requestKey } = parsed.data;
    const db = await createAdminClient();
    const { data: inserted, error } = await db.rpc("request_owner_fleet_payout", {
      p_owner: user.id, p_mode: midtransIsLive() ? "production" : "sandbox",
      p_key: requestKey, p_amount: amount, p_bank: bankName, p_account: accountNumber, p_holder: accountHolder,
    });
    if (error) throw new RequestError("Permohonan tidak dapat diproses. Periksa saldo dan data rekening.", 409);

    revalidatePath("/owner/tarik-dana");
    revalidatePath("/admin/penarikan");

    return NextResponse.json({
      success: true,
      message: "Permohonan penarikan dana berhasil dikirim! Menunggu konfirmasi admin.",
      data: inserted,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
