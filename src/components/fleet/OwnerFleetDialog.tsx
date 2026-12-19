"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useRef, useState, type ReactNode } from "react";
import { CalendarDays, X } from "lucide-react";
import { OwnerFleetSettings, type FleetSettingsTab } from "./OwnerFleetSettings";

type EditTab = "details" | FleetSettingsTab;

export function OwnerFleetDialog({ title, trigger, className, invalid, children, vehicleId, published, scheduleTriggerClass }: {
  title: string;
  trigger: ReactNode;
  className: string;
  invalid?: boolean;
  children: ReactNode;
  vehicleId?: string;
  published?: boolean;
  scheduleTriggerClass?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab,setTab] = useState<EditTab>("details");
  const [open,setOpen] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const tabs: {id:EditTab;label:string}[] = [
    {id:"details",label:"Informasi"},{id:"colors",label:"Warna"},
    ...(published ? [{id:"pickup" as const,label:"Penjemputan"}] : []),
    {id:"calendar",label:"Jadwal"},
  ];
  function switchTab(next:EditTab){
    setTab(next);
    scroll.current?.scrollTo({top:0});
  }
  function show(next:EditTab){
    switchTab(next);
    setOpen(true);
    dialog.current?.showModal();
  }
  return <>
    {scheduleTriggerClass && <button type="button" className={scheduleTriggerClass} onClick={()=>show("calendar")}><CalendarDays size={16} aria-hidden="true"/><LocalizedText text="Jadwal"/></button>}
    <button type="button" className={className} onClick={()=>show("details")}>{trigger}</button>
    <dialog ref={dialog} onClose={()=>{setOpen(false);setTab("details");}} aria-label={title}
      className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 max-h-[90dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/60 open:flex sm:inset-0 sm:m-auto sm:max-h-[85dvh] sm:rounded-3xl dark:bg-neutral-900 dark:text-neutral-100">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 pt-3 dark:border-neutral-800 dark:bg-neutral-900 sm:px-6">
        <div className="flex min-w-0 items-center justify-between gap-2 pb-3">
          <h2 className="wrap-break-word text-lg font-extrabold">{title}</h2>
          <button type="button" onClick={()=>dialog.current?.close()} className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 hover:bg-slate-50 dark:border-neutral-700 dark:hover:bg-neutral-800" aria-label="Tutup formulir"><X size={18} aria-hidden="true"/></button>
        </div>
        {vehicleId && <nav aria-label="Pengaturan armada" className="grid auto-cols-fr grid-flow-col gap-1 pb-2">
          {tabs.map(item=><button type="button" key={item.id} aria-current={tab===item.id?"page":undefined} onClick={()=>switchTab(item.id)}
            className={"min-h-11 min-w-0 wrap-break-word rounded-xl px-1 text-xs font-bold sm:text-sm "+(tab===item.id?"bg-[#2c6881] text-white":"bg-slate-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-200")}><LocalizedText text={item.label}/></button>)}
        </nav>}
      </header>
      <div ref={scroll} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 sm:px-6 sm:pb-6">
        {invalid && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-2.5 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-200"><LocalizedText text="Perubahan belum tersimpan. Periksa data armada."/></p>}
        <div hidden={tab!=="details"}>{children}</div>
        {open && vehicleId && tab!=="details" && <OwnerFleetSettings key={tab} vehicleId={vehicleId} tab={tab}/>}
      </div>
    </dialog>
  </>;
}
