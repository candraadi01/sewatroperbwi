import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { CalendarDays, CarFront, ChevronLeft, ChevronRight } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { ScheduleCalendarManager } from "@/components/admin/ScheduleCalendarManager";
import { FleetCalendar } from "./FleetCalendar";

export type CatalogScheduleSearch = { catalogId?: string; vehicle?: string; month?: string; result?: string };
const monthFormat = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });
const monthButton = "grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 hover:bg-slate-50 dark:border-neutral-700 dark:hover:bg-neutral-800";

export async function FleetSchedulePage({ ownerId, search, inline = false }: {
  ownerId?: string; search: CatalogScheduleSearch; inline?: boolean;
}) {
  const db = await createClient();
  const portal = ownerId ? "owner" : "admin";
  const base = inline && ownerId ? "/owner/armada" : "/" + portal + "/jadwal";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const month = search.month && /^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(search.month) ? search.month : today.slice(0, 7);

  const query = db.from("products").select("id,name,default_start_time,fleet_vehicle_id")
    .eq("status", "active").eq("is_owner_approved", true).eq("is_sample_data", false)
    .order("sort_order").order("name");

  if (ownerId) {
    const { data: vehicles, error } = await db.from("fleet_vehicles").select("id")
      .eq("owner_id", ownerId).not("published", "is", null);
    if (error) return <p role="alert" className="notice-error"><LocalizedText text={"Katalog Anda belum dapat dimuat."} /></p>;
    if (!vehicles?.length) return <EmptyCatalog portal={portal} />;
    query.in("fleet_vehicle_id", vehicles.map(({ id }) => id));
  }

  const { data: catalogs, error } = await query;
  if (error) return <p role="alert" className="notice-error"><LocalizedText text={"Katalog terbit belum dapat dimuat."} /></p>;
  const hasSelection = Boolean(search.catalogId || search.vehicle);
  const catalog = hasSelection
    ? catalogs?.find((item) => search.catalogId ? item.id === search.catalogId : item.fleet_vehicle_id === search.vehicle)
    : catalogs?.[0];
  if (!catalog && hasSelection) return <p className="rounded-xl border p-4 text-sm">
    <LocalizedText text={"Publikasi ini tidak aktif atau belum dapat dikelola."} />{" "}
    <Link href={base} className="font-semibold underline"><LocalizedText text={"Buka daftar jadwal"} /></Link>
  </p>;
  if (!catalog) return <EmptyCatalog portal={portal} />;

  const [year, monthNumber] = month.split("-").map(Number);
  const monthLabel = monthFormat.format(new Date(Date.UTC(year, monthNumber - 1, 1)));
  const monthLink = (offset: number) => `${base}?${new URLSearchParams({
    catalogId: catalog.id,
    month: new Date(Date.UTC(year, monthNumber - 1 + offset, 1)).toISOString().slice(0, 7),
  })}${inline ? "#jadwal-armada" : ""}`;
  const { data: days, error: calendarError } = catalog.fleet_vehicle_id
    ? await db.from("fleet_calendar_days").select("service_date,kind,note").eq("vehicle_id", catalog.fleet_vehicle_id)
        .gte("service_date", month + "-01")
        .lte("service_date", month + "-" + new Date(Date.UTC(year, monthNumber, 0)).getUTCDate())
    : { data: null, error: null };

  return (
    <div className="space-y-4">
      <form action={base + (inline ? "#jadwal-armada" : "")} className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs sm:grid-cols-[minmax(0,1fr)_minmax(9rem,13rem)_auto] sm:gap-3 sm:p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <label className="col-span-2 grid min-w-0 gap-1 text-xs font-semibold sm:col-span-1 sm:text-sm">
          <LocalizedText text={ownerId ? "Armada terbit" : "Katalog terbit"} />
          <select key={catalog.id} defaultValue={catalog.id} name="catalogId" className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm dark:border-neutral-700 dark:bg-neutral-800">
            {catalogs?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-semibold sm:text-sm"><LocalizedText text={"Bulan"} /><input key={month} type="month" lang="id" name="month" min="2000-01" max="2099-12" className="min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-sm dark:border-neutral-700 dark:bg-neutral-800" defaultValue={month} /></label>
        <button className="min-h-11 rounded-xl bg-[#256278] px-3.5 text-sm font-bold text-white hover:bg-[#1b4d60]"><LocalizedText text={"Tampilkan"} /></button>
      </form>
      {search.result && <p role="status" className={`rounded-xl border px-3 py-2.5 text-sm ${search.result === "saved" ? "border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200" : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200"}`}><LocalizedText text={search.result === "saved" ? "Jadwal katalog diperbarui." : search.result === "booked" ? "Rentang memuat tanggal yang sudah dipesan. Pilih rentang lain." : "Jadwal belum tersimpan. Pilih tanggal berlaku dengan rentang maksimal 91 hari."} /></p>}
      {catalog.fleet_vehicle_id ? (
        <section className="space-y-3" aria-label="Jadwal publikasi">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs sm:p-4 dark:border-neutral-800 dark:bg-neutral-900">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e7f2f6] text-[#255f74] dark:bg-sky-950 dark:text-sky-200"><CarFront size={20} aria-hidden="true" /></span>
              <div className="min-w-0"><h2 className="wrap-break-word text-base font-bold sm:text-lg">{catalog.name}</h2><p className="text-xs font-medium text-slate-600 dark:text-neutral-300">{monthLabel}</p></div>
            </div>
            <nav aria-label="Pilih bulan" className="flex gap-1.5">
              {month !== "2000-01" && <Link className={monthButton} href={monthLink(-1)} aria-label="Bulan sebelumnya"><ChevronLeft size={18} aria-hidden="true" /></Link>}
              {month !== "2099-12" && <Link className={monthButton} href={monthLink(1)} aria-label="Bulan berikutnya"><ChevronRight size={18} aria-hidden="true" /></Link>}
            </nav>
          </div>
          {calendarError ? <p role="alert" className="notice-error"><LocalizedText text={"Jadwal katalog belum dapat dimuat."} /></p> :
            <FleetCalendar key={catalog.id + month} catalogId={catalog.id} portal={portal} month={month} days={days ?? []} today={today} inline={inline} />}
        </section>
      ) : (
        <ScheduleCalendarManager key={catalog.id + month} packageId={catalog.id} packageName={catalog.name} defaultStartTime={catalog.default_start_time} initialMonth={month} />
      )}
    </div>
  );
}

function EmptyCatalog({ portal }: { portal: "admin" | "owner" }) {
  return <div className="grid justify-items-start gap-2 rounded-2xl border border-dashed border-slate-300 bg-white p-5 dark:border-neutral-700 dark:bg-neutral-900">
    <CalendarDays size={24} className="text-[#327691] dark:text-sky-300" aria-hidden="true" />
    <p className="text-sm font-semibold"><LocalizedText text={"Belum ada katalog yang dipublikasikan."} /></p>
    <Link href={portal === "owner" ? "/owner/armada" : "/admin/produk"} className="inline-flex min-h-11 items-center rounded-xl border border-slate-200 px-3 text-sm font-bold dark:border-neutral-700"><LocalizedText text={"Buka daftar publikasi"} /></Link>
  </div>;
}
