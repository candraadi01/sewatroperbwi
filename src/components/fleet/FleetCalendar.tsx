"use client";

import { useRef, useState } from "react";
import { saveVehicleCalendar } from "@/app/fleet-actions";

type Day = { service_date: string; kind: string; note: string };
const status: Record<string,string> = { available: "Tersedia", booking: "Dipesan", offline: "Sewa offline", personal: "Penggunaan pribadi", maintenance: "Perawatan" };
const field = "min-h-11 w-full rounded-xl border border-slate-300 bg-transparent px-3";

export function FleetCalendar({ catalogId, portal, month, days, today }: {
  catalogId: string; portal: "admin" | "owner"; month: string; days: Day[]; today: string;
}) {
  const [selected, select] = useState("");
  const panel = useRef<HTMLDialogElement>(null);
  const monthDate = new Date(month + "-01T00:00:00Z");
  const firstDay = (monthDate.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(monthDate.getUTCFullYear(),monthDate.getUTCMonth()+1,0)).getUTCDate();
  const lookup = new Map(days.map(day => [day.service_date, day]));
  const day = lookup.get(selected);
  const options = (suffix: string) => <form action={saveVehicleCalendar} key={selected + suffix} className="space-y-3">
    <input type="hidden" name="catalogId" value={catalogId} /><input type="hidden" name="portal" value={portal} /><input type="hidden" name="month" value={month} />
    <h3 className="font-bold">{selected || "Pilih tanggal"}</h3>
    <p className="text-sm">{selected ? status[day?.kind ?? "available"] : "Pilih hari untuk melihat atau mengubah jadwal."}</p>
    {day?.note && <p className="text-sm">{day.note}</p>}
    {selected && selected >= today && day?.kind !== "booking" && <>
      <label className="block text-sm">Tanggal mulai<input className={field} type="date" name="start" min={today} defaultValue={selected} required /></label>
      <label className="block text-sm">Tanggal akhir<input className={field} type="date" name="end" min={selected} defaultValue={selected} required /></label>
      <label className="block text-sm">Ketersediaan<select className={field} name="kind" defaultValue={day?.kind ?? "available"}>
        {Object.entries(status).filter(([key])=>key!=="booking").map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <details><summary className="cursor-pointer text-sm">Catatan</summary><textarea className={field} name="note" rows={3} maxLength={500} defaultValue={day?.note ?? ""} /></details>
      <button className="min-h-11 w-full rounded-xl bg-amber-400 px-4 font-semibold text-slate-950">Simpan jadwal</button>
    </>}
  </form>;
  return <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
    <section className="rounded-2xl border border-slate-300 p-3 sm:p-5" aria-label="Kalender katalog">
      <div className="mb-3 flex flex-wrap gap-3 text-xs"><span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-950">Tersedia</span><span className="rounded-md bg-sky-100 px-2 py-1 text-sky-900">Dipesan</span><span className="rounded-md bg-amber-100 px-2 py-1 text-amber-950">Tidak tersedia</span></div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {["Sen","Sel","Rab","Kam","Jum","Sab","Min"].map(name => <div key={name} className="text-center text-xs font-semibold">{name}</div>)}
        {Array.from({ length:firstDay },(_,index)=><div key={"empty"+index} />)}
        {Array.from({ length:count },(_,index)=>{
          const number=index+1, iso=month+"-"+String(number).padStart(2,"0");
          const kind=lookup.get(iso)?.kind ?? "available";
          return <button key={iso} type="button" onClick={()=>{ select(iso); if (window.matchMedia("(max-width: 1023px)").matches) panel.current?.showModal(); }}
            aria-label={iso+" "+status[kind]} aria-pressed={iso===selected}
            className={"min-h-11 rounded-lg border text-sm font-semibold "+(kind==="booking"?"bg-sky-100 text-sky-900":kind==="available"?"bg-emerald-50 text-emerald-950":"bg-amber-100 text-amber-950")}>{number}</button>;
        })}
      </div>
    </section>
    <aside className="hidden rounded-2xl border border-slate-300 p-5 lg:block">{options("desktop")}</aside>
    <dialog ref={panel} aria-label="Pengaturan tanggal katalog" className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-none rounded-t-2xl bg-white p-5 text-slate-950 backdrop:bg-black/60 lg:hidden">
      <button type="button" onClick={()=>panel.current?.close()} className="mb-3 min-h-11 rounded-xl border px-4 text-sm">Tutup</button>{options("mobile")}
    </dialog>
  </div>;
}
