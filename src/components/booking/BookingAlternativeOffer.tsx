"use client";

import { useState } from "react";
import { ArrowRight, CalendarDays, Car, CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { formatIDR } from "@/lib/utils/currency";

export type BookingAlternative = { id: string; service_date: string; start_time: string; vehicle_names: string[]; reason: string; expires_at: string; status: string };
export function BookingAlternativeOffer({ offer, total, requestedAt }: { offer: BookingAlternative; total: number; requestedAt: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<boolean | null>(null);
  async function respond(accept: boolean) {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/buyer/alternative", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: offer.id, accept }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      if (accept) { window.location.hash = "pembayaran"; }
      router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Tanggapan belum tersimpan."); }
    finally { setBusy(false); setConfirm(null); }
  }
  const expired = Date.parse(offer.expires_at)<=requestedAt;
  const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "full", timeZone: "Asia/Jakarta" });
  const expiry = new Intl.DateTimeFormat("id-ID", { dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Jakarta" });
  return <section className="space-y-4 rounded-2xl border border-[#327691] bg-white p-4 shadow-sm sm:p-6">
    <div className="flex items-start gap-3"><div className="grid size-11 shrink-0 place-items-center rounded-xl bg-sky-100 text-[#245c70]"><CalendarDays size={23}/></div><div><h2 className="text-lg font-extrabold"><LocalizedText text="Tawaran alternatif dari Admin"/></h2><p className="text-sm text-slate-600"><LocalizedText text="Tinjau jadwal dan armada yang ditawarkan."/></p></div></div>
    <div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
      <div className="flex gap-2"><CalendarDays size={18} className="shrink-0 text-[#327691]"/><div><p className="text-xs text-slate-600"><LocalizedText text="Jadwal alternatif"/></p><p className="font-bold">{date.format(new Date(offer.service_date+"T00:00:00+07:00"))} · {offer.start_time.slice(0,5)} WIB</p></div></div>
      <div className="flex gap-2"><Car size={18} className="shrink-0 text-[#327691]"/><div><p className="text-xs text-slate-600"><LocalizedText text="Armada"/></p><p className="font-bold break-words">{offer.vehicle_names.join(", ")}</p></div></div>
    </div>
    <p className="break-words text-sm">{offer.reason}</p>
    <div className="flex flex-wrap justify-between gap-2 text-sm"><span><LocalizedText text="Total biaya"/></span><strong>{formatIDR(total)}</strong></div>
    {expired?<p className="text-sm text-amber-800"><LocalizedText text="Tawaran berakhir. Hubungi Admin untuk jadwal baru."/></p>:<>
      <p className="text-xs text-slate-600"><LocalizedText text="Tanggapi sebelum"/> {expiry.format(new Date(offer.expires_at))} WIB</p>
      {confirm===null?<div className="grid gap-2 sm:grid-cols-2"><button type="button" onClick={()=>setConfirm(true)} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-3 font-bold text-white"><CheckCircle2 size={18}/><LocalizedText text="Terima tawaran"/></button><button type="button" onClick={()=>setConfirm(false)} className="min-h-12 rounded-xl border border-slate-300 px-3 font-semibold text-slate-700"><LocalizedText text="Tolak tawaran"/></button></div>:<div className="space-y-3 rounded-xl border p-3"><p className="text-sm font-semibold"><LocalizedText text={confirm?"Terima jadwal dan armada ini untuk melanjutkan pembayaran?":"Tolak tawaran ini?"}/></p><div className="flex flex-wrap gap-2"><button type="button" disabled={busy} onClick={()=>void respond(confirm)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-3 text-sm font-bold text-white disabled:opacity-50"><LocalizedText text={busy?"Memproses…":confirm?"Terima dan lanjut bayar":"Konfirmasi penolakan"}/><ArrowRight size={16}/></button><button type="button" disabled={busy} onClick={()=>setConfirm(null)} className="min-h-11 rounded-xl border px-4 text-sm font-semibold"><LocalizedText text="Kembali"/></button></div></div>}
    </>}
    {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
  </section>;
}
