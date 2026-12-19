"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useState } from "react";
import { ImagePlus, X } from "lucide-react";

const maxPhotos = 5;

export function FleetPhotoInput({ admin, photo, gallery }: { admin: boolean; photo: string; gallery: string }) {
  const [photos, setPhotos] = useState(() => [...new Set([photo, ...gallery.split(/\r?\n/)].filter(Boolean))]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function upload(files: File[]) {
    if (files.length > maxPhotos - photos.length) {
      setError("Maksimal 5 foto per armada.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      for (const file of files) {
        if (file.size > 3000000 || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
          throw new Error("Gunakan JPG, PNG, atau WebP maksimal 3 MB per foto.");
        }
        const data = new FormData();
        data.append("file", file);
        const response = await fetch(admin ? "/api/admin/upload" : "/api/owner/upload", { method: "POST", body: data, credentials: "same-origin" });
        const result = await response.json();
        if (!response.ok || !result.url) throw new Error(result.error || "Foto belum dapat diunggah.");
        setPhotos(old => [...old, result.url]);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Foto belum dapat diunggah.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="space-y-3 text-sm">
    <div className="flex items-center justify-between gap-2"><span className="font-semibold"><LocalizedText text={"Foto armada atau paket"} /></span><span className="text-xs text-slate-500">{photos.length}/{maxPhotos}{" "}<LocalizedText text={"foto"} /></span></div>
    <p className="text-xs text-slate-600"><LocalizedText text={"Minimal 1, maksimal 5 foto. JPG, PNG atau WebP, maksimal 3 MB per foto. Foto pertama menjadi foto utama."} /></p>
    <input type="hidden" name="photo" value={photos[0] ?? ""} />
    <input type="hidden" name="gallery" value={photos.slice(1).join("\n")} />
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {photos.map((url, index) => <div key={url + index} className="relative overflow-hidden rounded-xl border border-slate-200">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={url} alt={index === 0 ? "Foto utama" : "Foto tambahan " + index} className="aspect-video w-full object-cover" />
        <button type="button" disabled={busy} onClick={() => setPhotos(old => old.filter((_, i) => i !== index))} aria-label={"Hapus foto " + (index + 1)} className="absolute right-1 top-1 grid size-9 place-items-center rounded-full bg-black/65 text-white"><X size={16} /></button>
        {index === 0 ? <span className="absolute bottom-1 left-1 rounded bg-black/65 px-2 py-1 text-xs text-white"><LocalizedText text={"Utama"} /></span> : <button type="button" disabled={busy} onClick={() => setPhotos(old => [old[index], ...old.filter((_, i) => i !== index)])} className="w-full px-2 py-2 text-xs font-semibold"><LocalizedText text={"Jadikan utama"} /></button>}
      </div>)}
      {photos.length < maxPhotos && <label className="flex min-h-24 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-400 p-2 text-center text-xs font-semibold">
        <ImagePlus size={24} /> <LocalizedText text={busy ? "Mengunggah..." : "Pilih foto"} />
        <input type="file" multiple accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ""; if (files.length) void upload(files); }} />
      </label>}
    </div>
    {error && <p role="alert" className="text-red-700">{error}</p>}
    {busy && <p role="status" className="text-slate-600"><LocalizedText text={"Tunggu unggahan selesai sebelum menyimpan."} /></p>}
    <input className="sr-only" aria-label="Foto wajib diunggah" tabIndex={-1} value={photos.length && !busy ? "ok" : ""} onChange={() => {}} required />
  </div>;
}
