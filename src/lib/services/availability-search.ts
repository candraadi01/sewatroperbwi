import { getProducts } from "@/lib/services/catalog";
import { canSeeDemoFleet } from "@/lib/services/fleet-demo";
import { createAdminClient } from "@/lib/supabase/server";

export function parseSearchPassengers(value: unknown) {
  return typeof value === "string" && /^(?:[1-9][0-9]?|1[0-9]{2}|200)$/.test(value) ? Number(value) : 0;
}

export function jakartaDate() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", dateStyle: "short" }).format(new Date());
}

export type SearchCalendarItem = { product_id: string | null; service_date: string; needs_confirmation: boolean };

export async function getSearchCalendar(ids: string[], start: string, end: string, passengers: number, groupDates = false): Promise<SearchCalendarItem[]> {
  if (!ids.length) return [];
  const db = await createAdminClient();
  const { data, error } = await db.rpc("fleet_search_calendar", {
    p_products: ids,
    p_start: start,
    p_end: end,
    p_passengers: passengers || 1,
    p_include_fixture: await canSeeDemoFleet(),
    p_group_dates: groupDates,
  });
  if (error || !Array.isArray(data)) throw new Error("Jadwal pencarian belum dapat diperiksa.");
  return data as SearchCalendarItem[];
}

export async function getAvailabilityProducts(options: NonNullable<Parameters<typeof getProducts>[0]>, passengers: number) {
  const products = await getProducts(options);
  return products.filter((product) => !product.is_sample_data &&
    product.passenger_capacity * (product.slug.startsWith("armada-") ? 1 : 10) >= (passengers || 1));
}
