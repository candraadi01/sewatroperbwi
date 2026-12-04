import Image from "next/image";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { FleetCalendar } from "./FleetCalendar";

export async function FleetSchedulePage({ portal, search }: {
  portal: "admin" | "owner"; search: { vehicle?: string; month?: string; result?: string };
}) {
  const db = await createClient();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const month = search.month && /^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(search.month) ? search.month : today.slice(0,7);
  const { data: vehicles, error } = await db.from("fleet_vehicles").select("id,draft,published").order("created_at");
  if (error) return <p className="notice-error">Jadwal armada belum dapat dimuat.</p>;
  const vehicle = vehicles?.find(item => item.id === search.vehicle) ?? vehicles?.[0];
  if (!vehicle) return <p>Tambahkan kendaraan untuk mulai mengatur jadwal. <Link className="underline" href={"/"+portal+"/armada"}>Buka armada</Link></p>;
  const { data: days, error: daysError } = await db.from("fleet_calendar_days").select("service_date,kind,note")
    .eq("vehicle_id",vehicle.id).gte("service_date",month+"-01").lte("service_date",month+"-"+new Date(Date.UTC(Number(month.slice(0,4)),Number(month.slice(5,7)),0)).getUTCDate());
  if (daysError) return <p className="notice-error">Ketersediaan belum dapat diperiksa.</p>;
  const details = vehicle.published ?? vehicle.draft;
  const base = "/"+portal+"/jadwal";
  return <div className="mx-auto max-w-6xl space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-2"><h1 className="heading-1">Jadwal kendaraan</h1>{portal === "admin" && <Link className="text-sm underline" href={base+"?legacy=1"}>Lihat jadwal lama</Link>}</header>
    {search.result && <p role="status" className="rounded-xl border p-3 text-sm">{search.result==="saved"?"Jadwal diperbarui.":"Perubahan ditolak. Periksa rentang tanggal dan booking yang sudah tercatat."}</p>}
    <form action={base} className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
      <Image className="h-14 w-24 rounded-lg object-cover" src={details.photo} width={96} height={56} alt="" unoptimized />
      <label className="flex min-w-36 flex-1 flex-col gap-1 text-sm">Kendaraan<select name="vehicle" className="min-h-11 rounded-lg border bg-transparent px-3" defaultValue={vehicle.id}>
        {(vehicles ?? []).map(item=><option key={item.id} value={item.id}>{(item.published ?? item.draft).name}</option>)}
      </select></label>
      <label className="flex flex-col gap-1 text-sm">Bulan<input type="month" name="month" className="min-h-11 rounded-lg border bg-transparent px-3" defaultValue={month} /></label>
      <button className="min-h-11 rounded-lg bg-slate-900 px-4 font-semibold text-white">Tampilkan</button>
    </form>
    <FleetCalendar key={vehicle.id+month} vehicle={vehicle.id} portal={portal} month={month} days={days ?? []} today={today} />
  </div>;
}
