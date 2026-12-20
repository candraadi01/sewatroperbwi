"use client";

import { useState } from "react";
import { ArrowRight, CarFront, CalendarDays, ShieldCheck } from "lucide-react";
import { LocalizedText } from "@/lib/i18n/LocalizedText";

export function OwnerEnrollButton() {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function enroll() {
    setBusy(true);setError("");
    try {
      const response = await fetch("/api/account/owner-enroll", { method:"POST" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Pendaftaran belum berhasil.");
      window.location.assign("/owner");
    } catch (e) { setError(e instanceof Error ? e.message : "Pendaftaran belum berhasil."); setBusy(false); }
  }
  return <div className="space-y-5">
    <ul className="space-y-3 text-sm text-[#53606a]">
      <li className="flex gap-3"><CarFront size={19} className="shrink-0 text-[#805211]"/><LocalizedText text="Kelola armada dan ajukan publikasi ke Admin."/></li>
      <li className="flex gap-3"><CalendarDays size={19} className="shrink-0 text-[#805211]"/><LocalizedText text="Atur jadwal dan pantau transaksi armada Anda."/></li>
      <li className="flex gap-3"><ShieldCheck size={19} className="shrink-0 text-[#805211]"/><LocalizedText text="Publikasi armada ditinjau Admin sebelum tampil di katalog."/></li>
    </ul>
    {error&&<p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{error}</p>}
    <button type="button" disabled={busy} onClick={()=>void enroll()} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#f4bd42] px-4 font-bold text-[#192127] disabled:opacity-60"><LocalizedText text={busy?"Memproses…":"Aktifkan akun Owner"}/><ArrowRight size={18}/></button>
  </div>;
}
