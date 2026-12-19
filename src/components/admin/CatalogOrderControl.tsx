"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useRef, useState, type FormEvent } from "react";
import { ArrowDownUp, X } from "lucide-react";

type Package = { id: string; name: string };

export function CatalogOrderControl({ onSaved }: { onSaved: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [packages, setPackages] = useState<Package[]>([]);
  const [packageId, setPackageId] = useState("");
  const [position, setPosition] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function open() {
    dialog.current?.showModal();
    setBusy(true);
    setError("");
    setPackages([]);
    try {
      const response = await fetch("/api/admin/catalog-order", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setPackages(data.packages);
      setPackageId(data.packages[0]?.id ?? "");
      setPosition(1);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Daftar belum dapat dimuat.");
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/catalog-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: packageId, position }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      dialog.current?.close();
      onSaved();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Urutan belum tersimpan.");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" onClick={open} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-bold hover:bg-slate-100 dark:hover:bg-neutral-800">
      <ArrowDownUp size={16} aria-hidden="true" />{" "}<LocalizedText text={"Atur urutan"} />
    </button>
    <dialog ref={dialog} aria-labelledby="catalog-order-title" className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 shadow-xl backdrop:bg-black/40 dark:bg-neutral-900 dark:text-white">
      <form onSubmit={save} className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 id="catalog-order-title" className="text-lg font-bold"><LocalizedText text={"Urutan publikasi"} /></h2>
          <button type="button" aria-label="Tutup" className="grid size-11 place-items-center rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800" onClick={() => dialog.current?.close()}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        {packages.length > 0 && <>
          <label className="grid gap-1 text-sm font-semibold"><LocalizedText text={"Paket"} />
            <select className="min-h-11 w-full rounded-lg border border-slate-300 px-2" value={packageId} onChange={(event) => {
              setPackageId(event.target.value);
              setPosition(packages.findIndex((item) => item.id === event.target.value) + 1);
            }}>
              {packages.map((item, index) => <option key={item.id} value={item.id}>{index + 1}. {item.name}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold"><LocalizedText text={"Pindah ke posisi"} />
            <select className="min-h-11 w-full rounded-lg border border-slate-300 px-2" value={position} onChange={(event) => setPosition(Number(event.target.value))}>
              {packages.map((item, index) => <option key={item.id} value={index + 1}>{index + 1}</option>)}
            </select>
          </label>
          <p className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Paket lain bergeser otomatis. Empat posisi pertama tampil di beranda."} /></p>
        </>}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        {!packages.length && !error && <p role="status"><LocalizedText text={busy ? "Memuat paket…" : "Belum ada paket tayang."} /></p>}
        <button type="submit" disabled={busy || !packageId || !packages.length} className="min-h-11 w-full rounded-xl bg-[#2c6881] px-3 text-sm font-bold text-white disabled:opacity-50">
          <LocalizedText text={busy ? "Memproses…" : "Simpan urutan"} />
        </button>
      </form>
    </dialog>
  </>;
}
