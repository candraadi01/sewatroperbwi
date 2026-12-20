"use client";

import { LocalizedText, LocalizedInput } from "@/lib/i18n/LocalizedText";
import { useRef, useState } from "react";
import { CheckCircle2, X, XCircle, CalendarDays, ArrowLeft } from "lucide-react";
import { AlternativeOfferForm } from "./AlternativeOfferForm";
import { useRouter } from "next/navigation";

type ActionMode = "status" | "approve" | "reject" | "offer";

export function OrderActions({
  id,
  status, date, time, units, passengers,
}: {
  id: string;
  status: string; date: string; time: string; units: number; passengers: number;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<ActionMode>("status");
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  function show(next: ActionMode) { setError(""); setMode(next); dialog.current?.showModal(); }
  function done() { dialog.current?.close(); router.refresh(); }

  // Standard admin status transitions (post-approval flow)
  const next: Record<string, { value: string; label: string }[]> = {
    payment_received: [
      { value: "confirmed", label: "Konfirmasi kendaraan" },
      { value: "cancelled_by_admin", label: "Batalkan oleh admin" },
    ],
    confirmed: [
      { value: "in_progress", label: "Mulai perjalanan" },
      { value: "cancelled_by_admin", label: "Batalkan oleh admin" },
    ],
    in_progress: [{ value: "completed", label: "Selesaikan perjalanan" }],
  };

  async function change(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        id,
        status: form.get("status"),
        reason: form.get("reason"),
      };
      const st = String(form.get("start_time") || "").trim();
      if (st) body.start_time = st;

      const r = await fetch("/api/admin/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Gagal mengubah status.");
      done();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengubah status.");
    } finally {
      setBusy(false);
    }
  }

  async function approve(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const body: Record<string, unknown> = {
        id,
        note: String(form.get("note") || ""),
        expiresHours: Number(form.get("expiresHours") || 48),
      };
      const st = String(form.get("start_time") || "").trim();
      if (st) body.start_time = st;

      const r = await fetch("/api/admin/orders/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Gagal menyetujui pesanan.");
      done();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyetujui pesanan.");
    } finally {
      setBusy(false);
    }
  }

  async function reject(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/admin/orders/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          reason: String(form.get("reason") || ""),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "Gagal menolak pesanan.");
      done();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menolak pesanan.");
    } finally {
      setBusy(false);
    }
  }

  if (status === "pending_review") {
    return <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2.5">
        <button type="button" onClick={()=>show("approve")} className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-3 text-sm font-bold text-white hover:bg-[#23566c]"><CheckCircle2 size={17}/><LocalizedText text="Setujui"/></button>
        <button type="button" onClick={()=>show("reject")} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 text-sm font-bold text-rose-700 hover:bg-rose-100"><XCircle size={17}/><LocalizedText text="Tolak"/></button>
      </div>
      <dialog ref={dialog} onCancel={e=>{if(busy)e.preventDefault();}} onClose={()=>{setMode("status");setError("");}} aria-label="Tinjau pesanan" className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-t-3xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/60 open:flex sm:inset-0 sm:m-auto sm:max-h-[88dvh] sm:rounded-3xl dark:bg-neutral-900 dark:text-neutral-100 motion-safe:open:animate-[order-dialog-enter_200ms_ease-out]">
        <header className="flex shrink-0 items-center gap-3 border-b border-slate-200 p-4 sm:p-5 dark:border-neutral-800">
          <div className={`grid size-12 shrink-0 place-items-center rounded-2xl ${mode==="approve"?"bg-emerald-100 text-emerald-700":mode==="offer"?"bg-sky-100 text-sky-800":"bg-rose-100 text-rose-700"}`}>{mode==="approve"?<CheckCircle2 size={25}/>:mode==="offer"?<CalendarDays size={25}/>:<XCircle size={25}/>}</div>
          <div className="min-w-0 flex-1"><h2 className="text-lg font-extrabold"><LocalizedText text={mode==="approve"?"Setujui pesanan":mode==="offer"?"Tawarkan alternatif":"Tinjau penolakan"}/></h2><p className="text-xs text-slate-500"><LocalizedText text="Konfirmasi tindakan untuk pelanggan"/></p></div>
          <button type="button" disabled={busy} aria-label="Tutup" onClick={()=>dialog.current?.close()} className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200"><X size={19}/></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5">
          {mode==="approve" && <form onSubmit={approve} className="space-y-4">
            <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900"><LocalizedText text="Buyer akan menerima persetujuan dan dapat melanjutkan pembayaran."/></p>
            <label className="admin-field"><LocalizedText text="Catatan untuk Buyer (opsional)"/><LocalizedInput name="note" maxLength={1000} placeholder="Armada siap untuk perjalanan."/></label>
            <label className="admin-field"><LocalizedText text="Batas waktu pembayaran (jam)"/><input name="expiresHours" type="number" min={1} max={720} defaultValue={48} required/></label>
            {error&&<p role="alert" className="notice-error">{error}</p>}
            <button disabled={busy} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-4 font-bold text-white disabled:opacity-50"><CheckCircle2 size={18}/><LocalizedText text={busy?"Menyetujui…":"Konfirmasi persetujuan"}/></button>
          </form>}
          {mode==="reject" && <div className="space-y-4">
            <button disabled={busy} type="button" onClick={()=>{setMode("offer");setError("");}} className="flex w-full items-start gap-3 rounded-2xl border border-[#2c6881] bg-sky-50 p-4 text-left text-[#245c70] dark:bg-neutral-800"><CalendarDays size={22} className="shrink-0"/><span><strong className="block"><LocalizedText text="Tawarkan jadwal atau armada lain"/></strong><span className="mt-1 block text-sm"><LocalizedText text="Buyer dapat menerima tawaran dan langsung membayar."/></span></span></button>
            <form onSubmit={reject} className="space-y-4">
              <label className="admin-field"><LocalizedText text="Alasan penolakan"/><textarea name="reason" required maxLength={1000} rows={3}/></label>
              {error&&<p role="alert" className="notice-error">{error}</p>}
              <button disabled={busy} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 font-bold text-white disabled:opacity-50"><XCircle size={18}/><LocalizedText text={busy?"Menolak…":"Tolak pesanan"}/></button>
            </form>
          </div>}
          {mode==="offer" && <><button type="button" disabled={busy} onClick={()=>setMode("reject")} className="mb-3 inline-flex min-h-10 items-center gap-2 text-sm font-bold text-[#2c6881]"><ArrowLeft size={16}/><LocalizedText text="Kembali"/></button><AlternativeOfferForm id={id} date={date} time={time} units={units} passengers={passengers} busy={busy} setBusy={setBusy} onSuccess={done}/></>}
        </div>
      </dialog>
    </div>;
  }
  // Approved: show reject option (buyer hasn't paid yet, admin can still cancel)
  if (status === "approved") {
    return (
      <div className="space-y-3">
        <button
          className="text-sm text-red-600 dark:text-red-400 underline cursor-pointer"
          onClick={() => setMode(mode === "reject" ? "status" : "reject")}
          type="button"
        >
          <LocalizedText text={"Batalkan persetujuan"} />
        </button>
        {mode === "reject" && (
          <form
            onSubmit={reject}
            className="space-y-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg p-3"
          >
            <label className="admin-field">
              <LocalizedText text={"Alasan pembatalan"} />
              <input name="reason" required maxLength={1000} />
            </label>
            {error && (
              <p role="alert" className="notice-error">
                {error}
              </p>
            )}
            <button
              className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium w-full hover:bg-red-700 transition-colors cursor-pointer"
              disabled={busy}
            >
              <LocalizedText text={busy ? "Membatalkan…" : "Konfirmasi Pembatalan"} />
            </button>
          </form>
        )}
      </div>
    );
  }

  // Standard status transitions
  if (!next[status]) return null;

  return (
    <div className="space-y-3">
      <form onSubmit={change} className="space-y-3">
        <label className="admin-field">
          <LocalizedText text={"Tindakan"} />
          <select name="status">
            {next[status].map((n) => (
              <option key={n.value} value={n.value}>
                {n.label}
              </option>
            ))}
          </select>
        </label>
        <label className="admin-field">
          <LocalizedText text={"Alasan / catatan untuk riwayat buyer"} />
          <input name="reason" maxLength={1000} required />
        </label>
        {error && (
          <p role="alert" className="notice-error">
            {error}
          </p>
        )}
        <button className="action-link cursor-pointer" disabled={busy}>
          <LocalizedText text={busy ? "Menyimpan…" : "Simpan status"} />
        </button>
      </form>
    </div>
  );
}
