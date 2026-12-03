"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";

export async function saveEmailSettings(formData: FormData) {
  await requireAdmin();
  const db = await createClient();
  const enabled = formData.getAll("enabled").filter((value): value is string => typeof value === "string");
  const { error } = await db.rpc("save_email_notification_settings", { p_enabled: enabled });
  redirect(error ? "/admin/notifikasi?status=error" : "/admin/notifikasi?status=saved");
}