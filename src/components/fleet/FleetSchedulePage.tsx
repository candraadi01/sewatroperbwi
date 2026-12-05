import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ScheduleCalendarManager } from "@/components/admin/ScheduleCalendarManager";
import { FleetCalendar } from "./FleetCalendar";

export type CatalogScheduleSearch = { catalogId?: string; vehicle?: string; month?: string; result?: string };

export async function FleetSchedulePage({ ownerId, search }: {
  ownerId?: string; search: CatalogScheduleSearch;
}) {
  const db = await createClient();
  const portal = ownerId ? "owner" : "admin";
  const base = "/" + portal + "/jadwal";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const month = search.month && /^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(search.month) ? search.month : today.slice(0, 7);

  const query = db.from("products").select("id,name,default_start_time,fleet_vehicle_id")
    .eq("status", "active").eq("is_owner_approved", true).eq("is_sample_data", false)
    .order("sort_order").order("name");

  if (ownerId) {
    const { data: vehicles, error } = await db.from("fleet_vehicles").select("id")
      .eq("owner_id", ownerId).not("published", "is", null);
    if (error) return <p role="alert" className="notice-error">Katalog Anda belum dapat dimuat.</p>;
    if (!vehicles?.length) return <EmptyCatalog portal={portal} />;
    query.in("fleet_vehicle_id", vehicles.map(({ id }) => id));
  }

  const { data: catalogs, error } = await query;
  if (error) return <p role="alert" className="notice-error">Katalog terbit belum dapat dimuat.</p>;
  const catalog = catalogs?.find((item) => search.catalogId ? item.id === search.catalogId : item.fleet_vehicle_id === search.vehicle) ?? catalogs?.[0];
  if (!catalog) return <EmptyCatalog portal={portal} />;

  const { data: days, error: calendarError } = catalog.fleet_vehicle_id
    ? await db.from("fleet_calendar_days").select("service_date,kind,note").eq("vehicle_id", catalog.fleet_vehicle_id)
        .gte("service_date", month + "-01")
        .lte("service_date", month + "-" + new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate())
    : { data: null, error: null };

  return (
    <div className="space-y-4">
      <form action={base} className="flex flex-wrap items-end gap-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900">
        <label className="grid min-w-0 flex-[1_1_16rem] gap-1 text-sm font-semibold">
          {ownerId ? "Katalog terbit saya" : "Katalog terbit"}
          <select key={catalog.id} defaultValue={catalog.id} name="catalogId" className="min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-transparent px-3">
            {catalogs?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="grid gap-1 text-sm font-semibold">Bulan<input type="month" name="month" className="min-h-11 rounded-lg border border-slate-300 bg-transparent px-3" defaultValue={month} /></label>
        <button className="min-h-11 rounded-lg bg-[#327691] px-4 text-sm font-bold text-white">Tampilkan jadwal</button>
      </form>
      {search.result && <p role="status" className="rounded-xl border p-3 text-sm">{search.result === "saved" ? "Jadwal katalog diperbarui." : "Jadwal belum dapat disimpan. Periksa tanggal atau pesanan yang sudah tercatat."}</p>}
      {catalog.fleet_vehicle_id ? (
        <section className="space-y-3" aria-label="Jadwal publikasi">
          <h2 className="text-lg font-bold">{catalog.name}</h2>
          {calendarError ? <p role="alert" className="notice-error">Jadwal katalog belum dapat dimuat.</p> :
            <FleetCalendar key={catalog.id + month} catalogId={catalog.id} portal={portal} month={month} days={days ?? []} today={today} />}
        </section>
      ) : (
        <ScheduleCalendarManager key={catalog.id + month} packageId={catalog.id} packageName={catalog.name} defaultStartTime={catalog.default_start_time} initialMonth={month} />
      )}
    </div>
  );
}

function EmptyCatalog({ portal }: { portal: "admin" | "owner" }) {
  return <p className="rounded-xl border border-dashed p-4 text-sm">Belum ada katalog yang dipublikasikan.{" "}
    <Link href={portal === "owner" ? "/owner/armada" : "/admin/produk"} className="font-semibold underline">Buka daftar publikasi</Link>
  </p>;
}
