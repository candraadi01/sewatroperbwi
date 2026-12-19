"use client";

import { useState } from "react";
import { Upload } from "lucide-react";

export function FleetPhotoInput({ admin, photo, gallery }: { admin: boolean; photo: string; gallery: string }) {
  const [cover, setCover] = useState(photo);
  const [photos, setPhotos] = useState(gallery);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function upload(file: File, additional: boolean) {
    setBusy(true);
    setError("");
    try {
      const data = new FormData();
      data.append("file", file);
      const res = await fetch(admin ? "/api/admin/upload" : "/api/owner/upload", { method: "POST", body: data });
      const result = await res.json();
      if (!res.ok || !result.url) throw new Error(result.error || "Foto belum dapat diunggah.");
      if (additional) setPhotos((old) => [old.trim(), result.url].filter(Boolean).join("\n"));
      else setCover(result.url);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Foto belum dapat diunggah.");
    } finally { setBusy(false); }
  }
  const field = "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-neutral-900";
  return <div className="space-y-3 text-sm">
    <label className="block space-y-1"><span>Foto utama</span><input className={field} name="photo" value={cover} required maxLength={500} onChange={(e) => setCover(e.target.value)} placeholder="URL foto atau unggah foto" /></label>
    {/^(?:https:\/\/res\.cloudinary\.com\/|\/images\/)[^\s]+$/.test(cover) && (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={cover} alt="Pratinjau foto utama" className="aspect-video max-h-40 rounded-xl object-cover" />
    )}
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-3"><Upload size={16} /> {busy ? "Mengunggah…" : "Unggah foto utama"}<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file, false); e.target.value = ""; }} /></label>
    <label className="block space-y-1"><span>Galeri foto tambahan (satu URL per baris)</span><textarea name="gallery" className={field} maxLength={4000} rows={3} value={photos} onChange={(e) => setPhotos(e.target.value)} /></label>
    <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-3"><Upload size={16} /> Tambah foto galeri<input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(file, true); e.target.value = ""; }} /></label>
    {error && <p role="alert" className="text-red-700">{error}</p>}
  </div>;
}
