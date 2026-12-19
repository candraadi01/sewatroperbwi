"use client";

import { LocalizedText, LocalizedOption } from "@/lib/i18n/LocalizedText";
import Image from "next/image";
import { useState, type FormEvent } from "react";
import { FlipHorizontal2, ImagePlus, Save } from "lucide-react";
import { heroFleetColors, heroFleetPresets, heroFleetSchema, heroFleetSlide, type HeroFleetSlot } from "@/lib/hero-fleet";
import { prepareHeroPhoto } from "@/lib/hero-photo";

const fieldClass = "min-h-11 w-full rounded-xl border border-slate-300 bg-transparent px-3 text-sm dark:border-neutral-700";
const buttonClass = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-100 dark:border-neutral-700 dark:hover:bg-neutral-800";

export function HeroFleetEditor({ initial }: { initial: HeroFleetSlot[] }) {
  const [slots, setSlots] = useState(initial);
  const [uploading, setUploading] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [directionHints, setDirectionHints] = useState<Record<number, string>>({});
  const busy = saving || uploading !== null;

  function update(index: number, change: Partial<HeroFleetSlot>) {
    setSlots((current) => current.map((slot, i) => i === index ? { ...slot, ...change } : slot));
    setNotice("");
  }

  async function upload(index: number, file: File) {
    if (busy) return;
    setUploading(index);
    setError("");
    setNotice("");
    try {
      const prepared = await prepareHeroPhoto(file);
      const form = new FormData();
      form.set("file", prepared.photo);
      const response = await fetch("/api/admin/upload", { method: "POST", body: form });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Foto belum terunggah.");
      update(index, { photo: data.url, flip: prepared.flip === true });
      setDirectionHints((current) => ({
        ...current,
        [index]: prepared.flip === null ? "Arah foto belum pasti. Pastikan bagian depan Jeep menghadap ke kiri."
          : "Arah sudah disesuaikan. Periksa hasilnya di pratinjau.",
      }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Foto belum terunggah.");
    } finally {
      setUploading(null);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    const valid = heroFleetSchema.safeParse(slots);
    if (!valid.success) {
      setError("Periksa nama, warna, dan foto keempat Jeep.");
      return;
    }
    setSaving(true);
    try {
      const response = await fetch("/api/admin/hero-fleet", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(valid.data),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Pengaturan belum tersimpan.");
      setSlots(valid.data);
      setNotice("Pengaturan tersimpan. Buka beranda untuk melihat animasinya.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Pengaturan belum tersimpan.");
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={save} className="space-y-4">
    <div className="grid gap-3 md:grid-cols-2">
      {slots.map((slot, index) => {
        const slide = heroFleetSlide(slot);
        return <fieldset key={index} disabled={busy} className="min-w-0 space-y-3 rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-neutral-700 dark:bg-neutral-900">
          <legend className="px-1 text-sm font-bold"><LocalizedText text={"Jeep"} />{" "}{index + 1}</legend>
          <div className="rounded-xl bg-linear-to-b from-slate-700 to-slate-900">
            <Image src={slide.photo} alt={slot.name} width={768} height={512} sizes="(max-width: 767px) 90vw, 400px"
              className="mx-auto h-40 w-full object-contain sm:h-48"
              style={slide.flip ? { transform: "scaleX(-1)" } : undefined} />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid min-w-0 gap-1 text-sm font-medium"><LocalizedText text={"Nama di beranda"} />
              <input required maxLength={48} className={fieldClass} value={slot.name} onChange={(event) => update(index, { name: event.target.value })} />
            </label>
            <label className="grid min-w-0 gap-1 text-sm font-medium"><LocalizedText text={"Sumber foto"} />
              <select className={fieldClass} value={slot.photo ? "upload" : slot.preset} onChange={(event) => {
                const color = heroFleetColors.find((item) => item === event.target.value);
                if (color) update(index, { preset: color, name: heroFleetPresets[color].name, photo: null, flip: false });
              }}>
                {slot.photo &&<LocalizedOption value="upload" label={"Foto sendiri"} />}
                {heroFleetColors.map((color) => <option key={color} value={color}>{heroFleetPresets[color].label}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className={buttonClass + " relative cursor-pointer focus-within:ring-2 focus-within:ring-[#327691]"}>
              <ImagePlus size={16} aria-hidden="true" /> <LocalizedText text={uploading === index ? "Menyiapkan foto…" : "Unggah foto Jeep"} />
              <input className="sr-only" type="file" accept="image/jpeg,image/png,image/webp"
                aria-label={`Unggah foto Jeep ${index + 1}`} onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void upload(index, file);
                }} />
            </label>
            {slot.photo && <button type="button" aria-pressed={slot.flip} className={buttonClass} onClick={() => {
              update(index, { flip: !slot.flip });
              setDirectionHints((current) => ({ ...current, [index]: "Arah diubah. Periksa pratinjau sebelum menyimpan." }));
            }}>
              <FlipHorizontal2 size={16} aria-hidden="true" />{" "}<LocalizedText text={"Balik arah"} />
            </button>}
          </div>
          {slot.photo && directionHints[index] && <p role="status" className="text-xs text-slate-600 dark:text-slate-300">{directionHints[index]}</p>}
        </fieldset>;
      })}
    </div>
    {error && <p role="alert" className="notice-error">{error}</p>}
    {notice && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</p>}
    <button type="submit" disabled={busy} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#296780] px-4 text-sm font-bold text-white disabled:opacity-50 sm:w-auto">
      <Save size={17} aria-hidden="true" /> <LocalizedText text={saving ? "Menyimpan…" : "Simpan animasi Jeep"} />
    </button>
  </form>;
}
