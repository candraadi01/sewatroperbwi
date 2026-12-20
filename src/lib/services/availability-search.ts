import { getProducts } from "@/lib/services/catalog";
import { canSeeDemoFleet } from "@/lib/services/fleet-demo";
import { createAdminClient } from "@/lib/supabase/server";

export function parseSearchPassengers(value: unknown) {
  return typeof value === "string" && /^(?:[1-9][0-9]?|1[0-9]{2}|200)$/.test(value) ? Number(value) : 0;
}

export type SearchCalendarItem = { product_id: string | null; service_date: string; needs_confirmation: boolean };

export async function getSearchCalendar(ids: string[], start: string, end: string, passengers: number, groupDates = false): Promise<SearchCalendarItem[]> {
  if (!ids.length) return [];
  const db = await createAdminClient();
  const includeFixture = await canSeeDemoFleet();
  const results: SearchCalendarItem[] = [];
  for (let offset = 0; offset < ids.length; offset += 200) {
    const { data, error } = await db.rpc("fleet_search_calendar", {
      p_products: ids.slice(offset, offset + 200),
      p_start: start,
      p_end: end,
      p_passengers: passengers || 1,
      p_include_fixture: includeFixture,
      p_group_dates: groupDates,
    });
    if (error || !Array.isArray(data)) throw new Error("Jadwal pencarian belum dapat diperiksa.");
    results.push(...data as SearchCalendarItem[]);
  }
  if (!groupDates) return results;
  const grouped = new Map<string, SearchCalendarItem>();
  for (const item of results) {
    const previous = grouped.get(item.service_date);
    grouped.set(item.service_date, { ...item, needs_confirmation: item.needs_confirmation && (previous?.needs_confirmation ?? true) });
  }
  return [...grouped.values()].sort((a,b) => a.service_date.localeCompare(b.service_date));
}

export async function getAvailabilityProducts(options: NonNullable<Parameters<typeof getProducts>[0]>, passengers: number) {
  const products = await getProducts(options);
  return products.filter((product) => !product.is_sample_data &&
    product.passenger_capacity * (product.slug.startsWith("armada-") ? 1 : 10) >= (passengers || 1));
}
