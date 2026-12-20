"use client";

import { useState } from "react";
import { CalendarDays, Car, Search, Send } from "lucide-react";
import { LocalizedText } from "@/lib/i18n/LocalizedText";

type Vehicle = { id: string; name: string; seats: number };
export function AlternativeOfferForm({ id, date, time, units, passengers, busy, setBusy, onSuccess }: {
  id: string; date: string; time: string; units: number; passengers: number; busy: boolean;
  setBusy: (busy: boolean) => void; onSuccess: () => void;
}) {
  const [day, setDay] = useState(date);
  const [hour, setHour] = useState(time.slice(0, 5));
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  const [chosen, setChosen] = useState<string[]>([]);
  const [error, setError] = useState("");
  const seats = vehicles?.filter(v => chosen.includes(v.id)).reduce((sum, v) => sum + v.seats, 0) ?? 0;
  function clear() { setVehicles(null); setChosen([]); setError(""); }
  async function request(operation: "search" | "offer", form?: FormData) {
    setBusy(true); setError("");
    try {
      const body = { operation, id, date: day, time: hour, ...(operation === "offer" ? { vehicles: chosen, reason: String(form?.get("reason") ?? ""), hours: Number(form?.get("hours")) } : {}) };
      const response = await fetch("/api/admin/orders/alternative", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (operation === "search") { setVehicles(data.vehicles); setChosen([]); } else onSuccess();
    } catch (e) { setError(e instanceof Error ? e.message : "Tawaran belum dapat diproses."); }
    finally { setBusy(false); }
  }
  return <form className="space-y-4" onSubmit={e => { e.preventDefault(); void request("offer", new FormData(e.currentTarget)); }}>
    <p className="text-sm text-slate-600"><LocalizedText text="Pilih jadwal dan armada tersedia. Buyer dapat menerima tawaran selama 24 jam atau sebelum keberangkatan, dengan harga dan jumlah peserta yang sama." /></p>
    <div className="grid grid-cols-2 gap-3">
      <label className="admin-field min-w-0"><LocalizedText text="Tanggal alternatif"/><input type="date" required value={day} disabled={busy} onChange={e=>{setDay(e.target.value);clear();}} /></label>
      <label className="admin-field min-w-0"><LocalizedText text="Jam WIB"/><input type="time" required value={hour} disabled={busy} onChange={e=>{setHour(e.target.value);clear();}} /></label>
    </div>
    <button type="button" disabled={busy || !day || !hour} onClick={()=>void request("search")} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#2c6881] text-sm font-bold text-[#2c6881] disabled:opacity-50"><Search size={16}/><LocalizedText text="Cari armada tersedia"/></button>
    {vehicles && <div className="space-y-2 rounded-xl bg-slate-50 p-3 dark:bg-neutral-800">
      <div className="flex items-center gap-2 text-sm font-bold"><Car size={18}/><LocalizedText text="Pilih armada"/> · {chosen.length}/{units} Jeep</div>
      {vehicles.length ? vehicles.map(v => <label key={v.id} className="flex min-h-11 items-center gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 dark:bg-neutral-900">
        <input type="checkbox" checked={chosen.includes(v.id)} disabled={busy || (!chosen.includes(v.id) && chosen.length>=units)} onChange={e=>setChosen(old=>e.target.checked?[...old,v.id]:old.filter(id=>id!==v.id))}/><span className="min-w-0 flex-1 break-words text-sm font-semibold">{v.name}</span><span className="text-xs">{v.seats} <LocalizedText text="kursi"/></span>
      </label>) : <p className="text-sm text-slate-600"><LocalizedText text="Belum ada armada yang cocok. Coba tanggal lain."/></p>}
      <p className="text-xs"><LocalizedText text="Kapasitas dipilih"/> {seats}/{passengers}</p>
    </div>}
    <label className="admin-field"><LocalizedText text="Alasan dan catatan tawaran"/><textarea name="reason" required maxLength={1000} rows={3}/></label>
    <label className="admin-field"><LocalizedText text="Batas pembayaran setelah diterima (jam)"/><input type="number" name="hours" min={1} max={720} defaultValue={48} required/></label>
    {error && <p role="alert" className="notice-error">{error}</p>}
    <button disabled={busy || chosen.length!==units || seats<passengers} type="submit" className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-4 font-bold text-white disabled:opacity-50"><Send size={17}/><LocalizedText text={busy?"Memproses…":"Kirim tawaran ke Buyer"}/></button>
    <p className="flex gap-2 text-xs text-slate-500"><CalendarDays size={15}/><LocalizedText text="Ketersediaan diperiksa kembali saat Buyer menerima tawaran."/></p>
  </form>;
}
