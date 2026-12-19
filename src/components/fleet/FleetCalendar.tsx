"use client";

import { LocalizedText, LocalizedTextarea } from "@/lib/i18n/LocalizedText";
import { useEffect, useRef, useState } from "react";
import { CalendarDays, CalendarRange, Check, X } from "lucide-react";
import { saveVehicleCalendar } from "@/app/fleet-actions";

type Day = { service_date: string; kind: string; note: string };
const status: Record<string,string> = { available: "Tersedia", booking: "Dipesan", offline: "Tidak tersedia · Sewa di luar situs", personal: "Tidak tersedia · Keperluan pribadi", maintenance: "Tidak tersedia · Perawatan" };
const field = "mt-1 min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-2.5 dark:border-neutral-700 dark:bg-neutral-800";
const dayDate = new Intl.DateTimeFormat("id-ID", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const wideCalendar = "(min-width: 80rem)";
const tones = {
  available: { label: "Tersedia", dot: "bg-emerald-500", text: "text-emerald-800 dark:text-emerald-300", fill: "bg-emerald-50/70 dark:bg-emerald-950/30" },
  booking: { label: "Dipesan", dot: "bg-sky-500", text: "text-sky-800 dark:text-sky-300", fill: "bg-sky-50 dark:bg-sky-950/50" },
  closed: { label: "Tidak tersedia", dot: "bg-amber-500", text: "text-amber-900 dark:text-amber-300", fill: "bg-amber-50 dark:bg-amber-950/40" },
};

export function FleetCalendar({ catalogId, portal, month, days, today, inline = false, onSave, saving = false, initial = false }: {
  catalogId: string; portal: "admin" | "owner"; month: string; days: Day[]; today: string; inline?: boolean; onSave?: (form: FormData) => Promise<void>; saving?: boolean; initial?: boolean;
}) {
  const embedded = Boolean(onSave || initial);
  const SelectionForm = initial ? "div" : "form";
  const [selection, select] = useState<{ day: string; range: boolean }>();
  const [checked, setChecked] = useState<string[]>([]);
  const panel = useRef<HTMLDialogElement>(null);
  const monthDate = new Date(month + "-01T00:00:00Z");
  const firstDay = (monthDate.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(monthDate.getUTCFullYear(),monthDate.getUTCMonth()+1,0)).getUTCDate();
  const lookup = new Map(days.map(day => [day.service_date, day]));
  const first = month + "-01";
  const last = month + "-" + count;
  const editableFrom = today > first ? today : first;
  const selected = selection?.day ?? (editableFrom <= last
    ? Array.from({ length: count }, (_, index) => month + "-" + String(index + 1).padStart(2, "0"))
      .find((date) => date >= editableFrom && lookup.get(date)?.kind !== "booking") ?? ""
    : "");
  const day = lookup.get(selected);
  const range = selection?.range ?? false;

  function chooseDate(date: string, range = false) {
    select({ day: date, range });
    if (!window.matchMedia(wideCalendar).matches) panel.current?.showModal();
  }
  useEffect(() => {
    const media = window.matchMedia(wideCalendar);
    const closeOnWide = (event: MediaQueryListEvent) => { if (event.matches) panel.current?.close(); };
    media.addEventListener("change", closeOnWide);
    return () => media.removeEventListener("change", closeOnWide);
  }, []);

  const options = (suffix: string) => <form action={saveVehicleCalendar} key={selected + suffix + range} onSubmit={suffix === "mobile" ? () => panel.current?.close() : undefined} className="space-y-3">
    {inline && <input type="hidden" name="inline" value="1" />}<input type="hidden" name="catalogId" value={catalogId} /><input type="hidden" name="portal" value={portal} /><input type="hidden" name="month" value={month} />
    <h3 className="font-bold">{range ? "Atur rentang tanggal" : selected ? dayDate.format(new Date(`${selected}T00:00:00Z`)) : "Pilih tanggal"}</h3>
    <p className="text-sm text-slate-600 dark:text-neutral-300">{range ? "Terapkan satu status untuk beberapa hari." : selected ? status[day?.kind ?? "available"] : "Klik hari pada kalender atau pilih rentang tanggal."}</p>
    {!range && day?.note && <p className="wrap-break-word rounded-lg bg-slate-50 p-2 text-sm dark:bg-neutral-800">{day.note}</p>}
    {!range && selected && (selected < today || day?.kind === "booking") && <p className="text-xs font-medium text-slate-600 dark:text-neutral-300"><LocalizedText text={selected < today ? "Tanggal yang sudah lewat hanya bisa dilihat." : "Tanggal ini sudah dipesan dan terkunci."} /></p>}
    {selected && selected >= today && (range || day?.kind !== "booking") && <>
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-1 2xl:grid-cols-2">
        <label className="min-w-0 text-xs font-semibold"><LocalizedText text={"Mulai"} /><input className={field + " text-sm"} type="date" name="start" min={today} max="2099-12-31" defaultValue={selected} required onChange={(event) => {
          const end = event.currentTarget.form?.elements.namedItem("end");
          if (!(end instanceof HTMLInputElement)) return;
          end.min = event.currentTarget.value || today;
          if (end.value < end.min) end.value = end.min;
        }} /></label>
        <label className="min-w-0 text-xs font-semibold"><LocalizedText text={"Sampai"} /><input className={field + " text-sm"} type="date" name="end" min={selected} max="2099-12-31" defaultValue={range ? last : selected} required /></label>
      </div>
      <label className="block text-xs font-semibold"><LocalizedText text={"Ketersediaan"} /><select className={field + " text-sm"} name="kind" defaultValue={range ? "available" : day?.kind ?? "available"}>
        {Object.entries(status).filter(([key])=>key!=="booking").map(([key,label])=><option key={key} value={key}>{label}</option>)}
      </select></label>
      <label className="block text-xs font-semibold"><LocalizedText text={"Catatan penutupan"} />{" "}<span className="font-normal"><LocalizedText text={"(opsional)"} /></span>
        <LocalizedTextarea className={field + " py-2 text-sm"} name="note" rows={2} maxLength={500} placeholder="Misalnya servis atau sewa di luar situs" defaultValue={range ? "" : day?.note ?? ""} />
      </label>
      <button className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#256278] px-4 text-sm font-bold text-white hover:bg-[#1b4d60]"><Check size={16} aria-hidden="true" />{" "}<LocalizedText text={"Simpan jadwal"} /></button>
    </>}
  </form>;
  return <div className={embedded ? "min-w-0" : "grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(15rem,18rem)]"}>
    <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-2.5 shadow-xs sm:p-4 dark:border-neutral-800 dark:bg-neutral-900" aria-label="Kalender katalog">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Centang tanggal satu per satu, lalu pilih status dan simpan."} /></p>
        {!embedded && editableFrom <= last && <button type="button" onClick={() => chooseDate(editableFrom, true)} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#256278] px-3 text-sm font-bold text-white hover:bg-[#1b4d60]"><CalendarRange size={16} aria-hidden="true" />{" "}<LocalizedText text={"Atur rentang tanggal"} /></button>}
      </div>
      <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1.5 border-b border-slate-100 pb-3 text-xs font-semibold dark:border-neutral-800">
        {Object.values(tones).map(({ label, dot, text }) => <span key={label} className={`inline-flex items-center gap-1.5 ${text}`}><span aria-hidden="true" className={`size-2 rounded-full ${dot}`} />{label}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {["Sen","Sel","Rab","Kam","Jum","Sab","Min"].map(name => <div key={name} className="py-1 text-center text-xs font-semibold text-slate-600 dark:text-neutral-300">{name}</div>)}
        {Array.from({ length:firstDay },(_,index)=><div key={"empty"+index} />)}
        {Array.from({ length:count },(_,index)=>{
          const number=index+1, iso=month+"-"+String(number).padStart(2,"0");
          const kind = lookup.get(iso)?.kind ?? "available";
          const tone = kind === "available" || kind === "booking" ? tones[kind] : tones.closed;
          return <button key={iso} type="button" disabled={saving || iso < today || kind === "booking"} onClick={() => setChecked(old => old.includes(iso) ? old.filter(date => date !== iso) : [...old, iso])}
            aria-label={`${dayDate.format(new Date(`${iso}T00:00:00Z`))}, ${status[kind] ?? tone.label}`} aria-pressed={checked.includes(iso)} aria-current={iso === today ? "date" : undefined}
            className={`flex min-h-11 min-w-0 flex-col items-center justify-center gap-0.5 rounded-lg border text-xs font-bold tabular-nums hover:border-[#327691] sm:min-h-14 sm:text-sm ${tone.fill} ${tone.text} ${checked.includes(iso) || iso === today ? "border-[#327691] dark:border-sky-400" : "border-transparent"} ${checked.includes(iso) ? "ring-1 ring-inset ring-[#327691] dark:ring-sky-400" : ""}`}>
            {number}{checked.includes(iso) && <Check size={14} aria-hidden="true" />}<span className={`size-1.5 rounded-full ${tone.dot}`} aria-hidden="true" />
          </button>;
        })}
      </div>
      <SelectionForm action={embedded ? undefined : saveVehicleCalendar} onSubmit={onSave ? event => { event.preventDefault(); void onSave(new FormData(event.currentTarget as HTMLFormElement)); } : undefined} className="mt-4 space-y-3 rounded-xl border border-slate-200 p-3">
        {!initial && <>{inline && <input type="hidden" name="inline" value="1" />}<input type="hidden" name="catalogId" value={catalogId} /><input type="hidden" name="portal" value={portal} /><input type="hidden" name="month" value={month} />
        <input type="hidden" name="start" value={checked[0] ?? today} /><input type="hidden" name="end" value={checked[0] ?? today} /></>}
        {checked.map(date => <input key={date} type="hidden" name={initial ? "schedule_dates" : "dates"} value={date} />)}
        <div className="flex flex-wrap items-center justify-between gap-2"><strong>{checked.length}{" "}<LocalizedText text={"tanggal dipilih"} /></strong><div className="flex flex-wrap gap-3"><button type="button" disabled={saving} className="text-sm underline" onClick={() => setChecked(Array.from({length:count},(_,index)=>month+"-"+String(index+1).padStart(2,"0")).filter(date=>date>=today && lookup.get(date)?.kind!=="booking"))}><LocalizedText text="Pilih semua" /></button><button type="button" disabled={saving} className="text-sm underline" onClick={() => setChecked([])}><LocalizedText text={"Hapus pilihan"} /></button></div></div>
        <label className="block text-sm"><LocalizedText text={"Status tanggal terpilih"} /><select name={initial ? "schedule_kind" : "kind"} className={field}>{Object.entries(status).filter(([key])=>key!=="booking").map(([key,label])=><option key={key} value={key}>{label}</option>)}</select></label>
        <label className="block text-sm"><LocalizedText text={"Catatan (opsional)"} /><input name={initial ? "schedule_note" : "note"} maxLength={500} className={field} /></label>
        {!initial && <button disabled={!checked.length || saving} className="min-h-11 w-full rounded-xl bg-[#256278] px-3 font-bold text-white disabled:opacity-50"><LocalizedText text={saving ? "Menyimpan..." : "Simpan tanggal terpilih"} /></button>}
      </SelectionForm>
    </section>
    {!embedded && <aside className="hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-xs xl:block dark:border-neutral-800 dark:bg-neutral-900">
      <div className="mb-3 grid size-10 place-items-center rounded-xl bg-[#e7f2f6] text-[#255f74] dark:bg-sky-950 dark:text-sky-200"><CalendarDays size={20} aria-hidden="true" /></div>
      {options("desktop")}
    </aside>}
    {!embedded && <dialog ref={panel} aria-label="Pengaturan tanggal katalog" className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 max-h-[85dvh] w-full max-w-xl rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-slate-950 backdrop:bg-black/60 dark:bg-neutral-900 dark:text-white">
      <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 dark:border-neutral-800"><p className="text-xs font-bold text-slate-600 dark:text-neutral-300"><LocalizedText text={"Ketersediaan armada"} /></p><button type="button" onClick={() => panel.current?.close()} className="grid size-11 place-items-center rounded-xl border border-slate-200 dark:border-neutral-700" aria-label="Tutup pengaturan tanggal"><X size={19} aria-hidden="true" /></button></div>
      {options("mobile")}
    </dialog>}
  </div>;
}
