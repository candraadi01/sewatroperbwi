import { cache } from "react";
import { heroFleetSettingKey } from "@/lib/hero-fleet";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createPublicClient } from "@/lib/supabase/public";

export const getHeroFleetSetting = cache(async (): Promise<unknown> => {
  if (!isSupabaseConfigured()) return null;
  const { data, error } = await createPublicClient().from("site_settings").select("value")
    .eq("key", heroFleetSettingKey).maybeSingle();
  if (error) throw new Error("Pengaturan animasi Jeep belum dapat dimuat.");
  return data?.value ?? null;
});
