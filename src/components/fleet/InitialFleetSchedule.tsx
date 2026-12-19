"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { FleetCalendar } from "./FleetCalendar";

export function InitialFleetSchedule({today}:{today:string}){
  const [month,setMonth]=useState(today.slice(0,7));
  function move(offset:number){
    const [year,number]=month.split("-").map(Number);
    const next=new Date(Date.UTC(year,number-1+offset,1)).toISOString().slice(0,7);
    if(next>=today.slice(0,7)&&next<="2099-12")setMonth(next);
  }
  return <details className="space-y-3 rounded-xl border border-slate-200 p-3 sm:col-span-2">
    <summary className="cursor-pointer text-sm font-semibold"><LocalizedText text="Atur ketersediaan awal (opsional)"/></summary>
    <p className="text-xs text-slate-600"><LocalizedText text="Pilih tanggal pada satu bulan. Pengaturan akan tersimpan bersama pengajuan armada."/></p>
    <div className="flex items-center justify-between gap-2">
      <button type="button" disabled={month<=today.slice(0,7)} onClick={()=>move(-1)} className="grid size-11 place-items-center rounded-xl border disabled:opacity-40" aria-label="Bulan sebelumnya"><ChevronLeft size={20}/></button>
      <strong>{new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(month+"-01T00:00:00Z"))}</strong>
      <button type="button" disabled={month==="2099-12"} onClick={()=>move(1)} className="grid size-11 place-items-center rounded-xl border disabled:opacity-40" aria-label="Bulan berikutnya"><ChevronRight size={20}/></button>
    </div>
    <FleetCalendar key={month} catalogId="" portal="owner" month={month} days={[]} today={today} initial/>
  </details>;
}
