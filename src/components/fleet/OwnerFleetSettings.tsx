"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, MapPin, Palette } from "lucide-react";
import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { maxCustomFleetColors } from "@/lib/fleet-color-options";
import { loadOwnerFleetSettings, saveOwnerColorSettings, saveOwnerPickupSettings, saveOwnerSelectedDays } from "@/app/owner-fleet-settings-actions";
import { FleetCalendar } from "./FleetCalendar";
import { AreaForm } from "./PickupAreaForm";

type Settings = NonNullable<Awaited<ReturnType<typeof loadOwnerFleetSettings>>>;
export type FleetSettingsTab = "colors" | "pickup" | "calendar";
const dateWib = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Jakarta",year:"numeric",month:"2-digit",day:"2-digit"});
const monthFormat = new Intl.DateTimeFormat("id-ID",{month:"long",year:"numeric",timeZone:"UTC"});
const field="min-h-11 w-full rounded-xl border border-slate-300 px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900";
const primary="min-h-11 rounded-xl bg-[#256278] px-4 text-sm font-bold text-white disabled:opacity-50";

export function OwnerFleetSettings({ vehicleId, tab }: { vehicleId:string; tab:FleetSettingsTab }) {
  const [today] = useState(() => dateWib.format(new Date()));
  const [month,setMonth] = useState(today.slice(0,7));
  const [loaded,setLoaded] = useState<{month:string;settings:Settings|null;revision:number}>();
  const [revision,setRevision]=useState(0);
  const [result,setResult]=useState("");
  const [saving,setSaving]=useState(false);
  const settings=loaded?.month===month && loaded.revision===revision ? loaded.settings : undefined;
  useEffect(()=>{
    let active=true;
    void loadOwnerFleetSettings(vehicleId,month).then(settings=>{if(active)setLoaded({month,settings,revision});}).catch(()=>{if(active)setLoaded({month,settings:null,revision});});
    return ()=>{active=false;};
  },[vehicleId,month,revision]);
  function moveMonth(offset:number){
    const [year,number]=month.split("-").map(Number);
    const next=new Date(Date.UTC(year,number-1+offset,1)).toISOString().slice(0,7);
    if(next>=today.slice(0,7)&&next<="2099-12"){setMonth(next);setResult("");}
  }
  async function save(form:FormData){
    if(saving)return;
    setSaving(true);
    try{
        const response=tab==="colors"?await saveOwnerColorSettings(vehicleId,form):tab==="pickup"?await saveOwnerPickupSettings(vehicleId,form):await saveOwnerSelectedDays(vehicleId,month,form);
        setResult(response);
        if(response==="saved")setRevision(value=>value+1);
    }catch{setResult("error");}
    finally{setSaving(false);}
  }
  function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    const submitter=(event.nativeEvent as SubmitEvent).submitter;
    void save(new FormData(event.currentTarget,submitter));
  }
  return <div className="space-y-4 pt-3">
    {tab==="calendar" && <div className="flex items-center justify-between gap-2">
      <button type="button" disabled={month<=today.slice(0,7)||saving} onClick={()=>moveMonth(-1)} className="grid size-11 place-items-center rounded-xl border disabled:opacity-40" aria-label="Bulan sebelumnya"><ChevronLeft size={20}/></button>
      <h3 className="text-base font-bold">{monthFormat.format(new Date(month+"-01T00:00:00Z"))}</h3>
      <button type="button" disabled={month==="2099-12"||saving} onClick={()=>moveMonth(1)} className="grid size-11 place-items-center rounded-xl border disabled:opacity-40" aria-label="Bulan berikutnya"><ChevronRight size={20}/></button>
    </div>}
    {result && <p role="status" className={result==="saved"?"rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900":"rounded-xl bg-rose-50 p-3 text-sm text-rose-900"}><LocalizedText text={result==="saved"?"Perubahan tersimpan.":result==="booked"?"Tanggal sudah dipesan. Pilih tanggal lain.":result==="invalid"?"Gunakan nama warna yang unik.":"Perubahan belum tersimpan. Periksa data dan coba lagi."}/></p>}
    {settings===undefined ? <p role="status" className="py-6 text-center text-sm"><LocalizedText text="Memuat pengaturan..." /></p> : settings===null ? <p role="alert" className="notice-error"><LocalizedText text="Pengaturan belum dapat dimuat." /></p> : <>
      {tab==="calendar" && (settings.days===null ? <p role="alert" className="notice-error">Jadwal belum dapat dimuat.</p> : <FleetCalendar key={month+revision} catalogId={settings.productId??vehicleId} portal="owner" month={month} today={today} days={settings.days} onSave={save} saving={saving}/>)}
      {tab==="colors" && (settings.colors ? <form onSubmit={submit} className="space-y-4">
        <p className="flex items-center gap-2 text-sm"><Palette size={16}/><LocalizedText text="Centang warna yang dapat dipilih Buyer."/></p>
        <fieldset disabled={saving} className="grid grid-cols-2 gap-2 sm:grid-cols-3">{settings.colors.options.map(color=><label key={color.name} className="flex min-h-12 min-w-0 items-center gap-2 rounded-xl border p-2 text-sm"><input type="checkbox" name="colors" value={color.name} defaultChecked={settings.colors!.available.includes(color.name)}/><span className="size-4 shrink-0 rounded-full border" style={{backgroundColor:color.swatch}}/><span className="wrap-break-word">{color.label}</span></label>)}</fieldset>
        {settings.colors.custom.length<maxCustomFleetColors && <fieldset disabled={saving} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-xl border p-3"><legend className="px-1 text-sm font-semibold"><LocalizedText text="Tambah warna custom"/></legend><label className="grid gap-1 text-sm"><LocalizedText text="Nama warna"/><input name="newColor" maxLength={30} placeholder="Contoh: Biru tua" className={field}/></label><label className="grid gap-1 text-sm"><LocalizedText text="Warna"/><input type="color" name="swatch" defaultValue="#327691" className="h-11 w-14 rounded-lg border p-1"/></label></fieldset>}
        <button className={primary} disabled={saving}><LocalizedText text={saving?"Menyimpan...":"Simpan warna"}/></button>
      </form>:<p role="alert" className="notice-error">Pilihan warna belum dapat dimuat.</p>)}
      {tab==="pickup" && <div className="space-y-3">
        <p className="flex gap-2 text-sm"><MapPin size={16} className="shrink-0"/><LocalizedText text="Atur lokasi dan biaya tambahan per Jeep. Isi Rp 0 untuk penjemputan gratis."/></p>
        {!settings.published||!settings.productId ? <p className="text-sm text-slate-600"><LocalizedText text="Lokasi penjemputan dapat diatur setelah armada terbit."/></p> : settings.areas===null ? <p role="alert" className="notice-error">Lokasi belum dapat dimuat.</p> : <fieldset disabled={saving} className="space-y-3">
          {settings.areas.map(area=><details key={area.id} className="rounded-xl border p-3"><summary className="cursor-pointer font-semibold">{area.name} · {area.additional_cost===0?"Gratis":"+Rp "+area.additional_cost.toLocaleString("id-ID")}</summary><div className="mt-3"><AreaForm area={area} onSubmit={submit}/></div></details>)}
          <h3 className="font-bold"><LocalizedText text="Tambah lokasi"/></h3><AreaForm key={revision} onSubmit={submit}/>
        </fieldset>}
      </div>}
    </>}
  </div>;
}
