import { z } from "zod";
import { createPublicClient } from "@/lib/supabase/public";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const passengerOptionsKey = "search_passenger_options";
const defaults = [1, 2, 3, 4, 5, 6, 7, 8];
export const passengerOptionsSchema = z.array(z.number().int().min(1).max(200)).min(1).max(200);

export async function getPassengerOptions(): Promise<number[]> {
  if (!isSupabaseConfigured()) return defaults;
  const { data, error } = await createPublicClient().from("site_settings")
    .select("value").eq("key", passengerOptionsKey).maybeSingle();
  if (error) return defaults;
  const parsed = passengerOptionsSchema.safeParse(data?.value);
  return parsed.success ? [...new Set(parsed.data)].sort((a, b) => a - b) : defaults;
}
