import { canSeeDemoFleet } from "@/lib/services/fleet-demo";
import Image from "next/image";
import Link from "next/link";
import { z } from "zod";
import { createPublicClient } from "@/lib/supabase/public";
import { formatIDR } from "@/lib/utils/currency";
import styles from "@/components/landing/cinematic.module.css";

type Vehicle = { id:string; name:string; model:string; photo:string; description:string; facilities:string; seats:number; sale_price:number; is_fixture:boolean };
export const metadata = { title: "Armada Jeep Trooper" };
export default async function PublicFleetPage({ searchParams }: { searchParams: Promise<{ date?:string; peserta?:string }> }) {
  const params = await searchParams;
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(new Date());
  const parsed = z.object({ date:z.iso.date().optional(), peserta:z.coerce.number().int().min(1).max(20).optional() }).safeParse(params);
  const queryDate = parsed.success ? parsed.data.date : undefined;
  const valid = parsed.success && (!queryDate || queryDate>=today);
  const search = valid ? parsed.data : {};
  const db = createPublicClient();
  const { data,error } = await db.rpc("public_fleet_catalog", { p_date:search.date ?? null,p_passengers:search.peserta ?? null, p_include_fixture:await canSeeDemoFleet() })
    ;
  const vehicles = Array.isArray(data) ? data as Vehicle[] : [];
  return <main className={styles.landing+" "+styles.publicPageBackdrop+" min-h-screen"}>
    <div className="mx-auto max-w-7xl space-y-6 px-4 py-10 sm:px-6">
      <header><h1 className="text-3xl font-bold sm:text-5xl">Armada Jeep Trooper</h1>
        <p className="mt-2 max-w-xl text-sm">Sewa unit tertentu. Ketersediaan diperiksa kembali saat pengajuan dan dikonfirmasi Admin.</p></header>
      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
        <label className="grid gap-1 text-sm">Tanggal sewa<input className="min-h-11 rounded-lg border bg-transparent px-3" type="date" name="date" min={today} defaultValue={queryDate} required /></label>
        <label className="grid gap-1 text-sm">Peserta per Jeep<input className="min-h-11 rounded-lg border bg-transparent px-3" type="number" name="peserta" min={1} max={20} defaultValue={search.peserta ?? 1} required /></label>
        <button className="min-h-11 rounded-xl bg-amber-400 px-4 font-bold text-slate-950">Cek ketersediaan</button>
        <Link prefetch={false} href={search.date ? "/sewa?date="+search.date+"&peserta="+(search.peserta ?? 1) : "/sewa"} className="inline-flex min-h-11 items-center px-3 text-sm underline">Cari paket wisata</Link>
      </form>
      {!valid && <p role="alert">Tanggal atau jumlah peserta tidak valid.</p>}
      {error ? <p role="alert">Ketersediaan armada belum dapat diperiksa.</p> : vehicles?.length ? (
        <div className="grid gap-4 min-[460px]:grid-cols-2 lg:grid-cols-3">
          {vehicles.map(v => <article key={v.id} className="flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-[var(--surface)]">
            <Image src={v.photo} alt={v.name} className="aspect-[4/3] w-full object-cover" width={480} height={360} unoptimized />
            <div className="flex flex-1 flex-col gap-2 p-4">
              <h2 className="break-words text-lg font-bold">{v.name}</h2><p className="text-xs">{v.model} &middot; {v.seats} peserta</p>
              {v.is_fixture && <p className="text-xs font-semibold text-amber-700">Armada demo</p>}
              <p className="text-sm">{v.description}</p>{v.facilities && <p className="text-xs">{v.facilities}</p>}
              <p className="mt-auto font-bold">{formatIDR(v.sale_price)}</p>
              <Link href={"/sewa/armada-"+v.id+(search.date ? "?date="+search.date+"&peserta="+(search.peserta ?? 1) : "")} className="flex min-h-11 items-center justify-center rounded-lg bg-amber-400 px-3 font-bold text-slate-950">Booking unit</Link>
            </div>
          </article>)}
        </div>
      ) : <p className="rounded-xl border p-4">Tidak ada armada yang sesuai. Coba tanggal atau jumlah peserta lain.</p>}
    </div>
  </main>;
}
