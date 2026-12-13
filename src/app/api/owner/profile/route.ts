import { z } from "zod";
import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import {
  assertSameOrigin,
  readJson,
  errorResponse,
  RequestError,
} from "@/lib/security/http";
import { getSiteSettings } from "@/lib/services/settings";
import { getOwnerPayoutAccount, isOwnerAccountNumber, normalizeOwnerAccountNumber } from "@/lib/owner-payout-account";

const updateProfileSchema = z
  .object({
    fullName: z.string().trim().min(2, "Nama minimal 2 karakter").max(100),
    phone: z.string().trim().min(8, "Nomor WhatsApp minimal 8 digit").max(20),
    poName: z.string().trim().max(100).optional(),
    bankName: z.string().trim().max(50),
    accountNumber: z.string().max(50).transform(normalizeOwnerAccountNumber),
    accountHolder: z.string().trim().max(100),
    briAccount: z.string().trim().max(35).optional(),
    bcaAccount: z.string().trim().max(35).optional(),
    businessEmail: z.string().trim().max(100).optional(),
    developerCredit: z.string().trim().max(50).optional(),
  })
  .strict()
  .refine(({ bankName, accountNumber, accountHolder }) =>
    (!bankName && !accountNumber && !accountHolder)
    || (bankName.length >= 2 && isOwnerAccountNumber(accountNumber) && accountHolder.length >= 2),
    "Lengkapi bank, nomor rekening yang valid, dan nama pemilik rekening.",
  );

export async function GET() {
  try {
    const user = await getAuthUser();
    if (!user || (!user.roles.includes("owner") && !user.roles.includes("admin"))) {
      throw new RequestError("Akses pemilik armada diperlukan.", 403);
    }

    const db = await createClient();
    const settings = await getSiteSettings();

    // Ambil data profile & auth user metadata
    const [{ data: profile }, { data: authUser }] = await Promise.all([
      db.from("profiles").select("full_name, phone, email").eq("id", user.id).single(),
      db.auth.getUser(),
    ]);

    const metadata = authUser?.user?.user_metadata || {};

    return NextResponse.json({
      fullName: profile?.full_name || user.fullName || "",
      email: profile?.email || user.email || "",
      phone: profile?.phone || metadata.phone || "",
      poName: metadata.po_name || "",
      ...getOwnerPayoutAccount(metadata),
      briAccount: settings.bank_bri_account || "000000",
      bcaAccount: settings.bank_bca_account || "000000",
      businessEmail: settings.contact_email || "info@kulinosewatroper.com",
      developerCredit: settings.developer_credit || "candra",
    });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user || (!user.roles.includes("owner") && !user.roles.includes("admin"))) {
      throw new RequestError("Akses pemilik armada diperlukan.", 403);
    }

    const body = await readJson(request);
    const parsed = updateProfileSchema.safeParse(body);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => i.message).join(", ");
      throw new RequestError(msg || "Data profil tidak valid.", 400);
    }

    const {
      fullName,
      phone,
      poName,
      bankName,
      accountNumber,
      accountHolder,
      briAccount,
      bcaAccount,
      businessEmail,
      developerCredit,
    } = parsed.data;

    const isAdmin = user.roles.includes("admin");
    if (!isAdmin && [briAccount, bcaAccount, businessEmail, developerCredit].some((value) => value !== undefined)) {
      throw new RequestError("Pengaturan publik hanya dapat diubah oleh admin.", 403);
    }

    const db = await createClient();

    // 1. Update tabel profiles
    const { error: profileError } = await db
      .from("profiles")
      .update({
        full_name: fullName,
        phone,
        updated_at: new Date().toISOString(),
      })
      .eq("id", user.id);

    if (profileError) {
      throw new RequestError("Profil belum dapat disimpan.", 503);
    }

    // 2. Update auth user metadata
    const { error: metadataError } = await db.auth.updateUser({
      data: {
        full_name: fullName,
        phone,
        po_name: poName || "",
        bank_name: bankName,
        account_number: accountNumber,
        account_holder: accountHolder,
      },
    });
    if (metadataError) throw new RequestError("Data rekening profil belum dapat disimpan.", 503);

    if (isAdmin && [briAccount, bcaAccount, businessEmail, developerCredit].some((value) => value !== undefined)) {
      const settingsRows = [
        { key: "contact_email", value: businessEmail, category: "contact" },
        { key: "bank_bri_account", value: briAccount, category: "finance" },
        { key: "bank_bca_account", value: bcaAccount, category: "finance" },
        { key: "developer_credit", value: developerCredit, category: "general" },
      ].filter(({ value }) => value !== undefined).map((r) => ({
        ...r,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }));

      const { error } = await db.from("site_settings").upsert(settingsRows, { onConflict: "key" });
      if (error) throw new RequestError("Pengaturan publik belum dapat disimpan.", 503);
      revalidatePath("/", "layout");
    }

    revalidatePath("/owner/profil");
    revalidatePath("/owner/tarik-dana");
    revalidatePath("/owner");

    return NextResponse.json({
      success: true,
      message: "Profil berhasil diperbarui.",
    });
  } catch (e) {
    return errorResponse(e);
  }
}
