"use client";

import { LocalizedText, LocalizedInput, LocalizedOption, LocalizedTextarea } from "@/lib/i18n/LocalizedText";
import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { 
  X, 
  Check, 
  AlertCircle, 
  ExternalLink, 
  DollarSign, 
  Clock, 
  MapPin, 
  Sparkles, 
  Layers,
  Eye,
  Palette
} from "lucide-react";
import { PickupAreasLink } from "./PickupAreasLink";
import { TimeListEditor } from "./TimeListEditor";
import { ScheduleCalendarManager } from "./ScheduleCalendarManager";
import { CoordinateMapPicker } from "./CoordinateMapPicker";
import { resolveProductCoordinates } from "@/lib/utils/destinations";
import { formatIDR } from "@/lib/utils/currency";
import type { Product } from "@/types/database";

type Row = Record<string, unknown>;

interface ProductEditorFormProps {
  selected: Row;
  onClose: () => void;
  busy: boolean;
  error: string;
  onSave: (e: React.FormEvent<HTMLFormElement>) => Promise<void>;
  onUpload: (key: string, file?: File) => Promise<string | undefined>;
}

export function ProductEditorForm(props: ProductEditorFormProps) {
  const {
    selected,
    onClose,
    busy,
    error,
    onSave,
    onUpload,
  } = props;
  const [activeTab, setActiveTab] = useState<"info" | "pricing" | "schedule" | "route" | "facilities">("info");

  // State lokal untuk live preview buyer
  const [name, setName] = useState<string>(String(selected.name || ""));
  const [slug, setSlug] = useState<string>(String(selected.slug || ""));
  const [shortDesc, setShortDesc] = useState<string>(String(selected.short_description || ""));
  const [price, setPrice] = useState<number>(Number(selected.base_price || 0));
  const [capacity, setCapacity] = useState<number>(Number(selected.passenger_capacity || 4));
  const [durationMin, setDurationMin] = useState<number>(Number(selected.duration_minutes || 480));
  const [driverIncluded, setDriverIncluded] = useState<boolean>(
    selected.driver_included !== undefined ? Boolean(selected.driver_included) : true
  );
  const [coverUrl, setCoverUrl] = useState<string>(String(selected.cover_image_url || ""));
  const [routeName, setRouteName] = useState(String(selected.route_name ?? ""));
  const [bestSeller, setBestSeller] = useState(selected.is_best_seller === true);
  const [departureTimes, setDepartureTimes] = useState(String(selected.default_start_time || "08:00"));
  const [mapOpen, setMapOpen] = useState(false);
  const fallbackCoord = resolveProductCoordinates(selected as unknown as Product);
  const settingsLinkClass = "inline-flex min-h-11 max-w-full items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-semibold text-[#255b70] hover:bg-sky-50 dark:border-slate-600 dark:text-sky-100 dark:hover:bg-slate-800";
  const [latitude, setLatitude] = useState<string>(
    selected.latitude !== undefined && selected.latitude !== null && selected.latitude !== ""
      ? String(selected.latitude)
      : ""
  );
  const [longitude, setLongitude] = useState<string>(
    selected.longitude !== undefined && selected.longitude !== null && selected.longitude !== ""
      ? String(selected.longitude)
      : ""
  );
  const [locationLabel, setLocationLabel] = useState<string>(
    String(selected.location_label || "")
  );

  const tabs = [
    { id: "info", label: "Info & foto", icon: Layers },
    { id: "pricing", label: "Tarif & Kapasitas", icon: DollarSign },
    { id: "schedule", label: "Jadwal & Kuota", icon: Clock },
    { id: "route", label: "Rute & jemput", icon: MapPin },
    { id: "facilities", label: "Fasilitas", icon: Sparkles },
  ] as const;

  return (
    <section className="bg-white dark:bg-neutral-900 rounded-3xl border border-[#e4ebef] dark:border-neutral-800 shadow-md overflow-hidden">
      {/* 1. Header Modal: Navigasi Bersih & Tombol Aksi */}
      <div className="p-3.5 sm:p-5 bg-slate-50/80 dark:bg-neutral-800/60 border-b border-[#e4ebef] dark:border-neutral-800 flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            {Boolean(selected.id) && Boolean(slug) && (
              <a
                href={`/sewa/${slug}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2.5 py-0.5 rounded-md transition"
              >
                <Eye size={12} />
                <span><LocalizedText text={"Lihat paket"} /></span>
                <ExternalLink size={10} />
              </a>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-[#1e293b] dark:text-neutral-100 mt-1">
            {selected.id ? `Edit Paket: ${name || "Tour Trooper"}` : "Tambah paket"}
          </h2>
        </div>

        <button
          onClick={onClose}
          disabled={busy}
          className="shrink-0 w-11 h-11 rounded-xl bg-white dark:bg-neutral-800 hover:bg-slate-100 text-slate-600 dark:text-neutral-300 border border-slate-200 dark:border-neutral-700 flex items-center justify-center transition cursor-pointer"
          title="Tutup Formulir"
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex items-center gap-3 border-b border-[#e4ebef] bg-slate-50/70 px-3.5 py-3 sm:px-5 dark:border-neutral-800 dark:bg-neutral-800/40">
        <div className="relative size-16 shrink-0 overflow-hidden rounded-xl bg-slate-200 sm:size-20">
          <Image src={coverUrl || "/images/landing/tour-trooper-baluran-savana.jpg"} alt="" fill sizes="80px" className="object-cover" />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#327691] dark:text-sky-300"><LocalizedText text={"Pratinjau katalog"} /></p>
          <p className="line-clamp-2 font-bold text-slate-900 dark:text-neutral-100">{name || "Nama paket"}</p>
          {routeName.trim() && <p className="flex items-start gap-1.5 break-words text-xs text-slate-600 dark:text-neutral-300"><MapPin size={14} className="shrink-0 text-amber-700" aria-hidden="true" />{routeName.trim()}</p>}
          <p className="text-sm font-semibold text-slate-700 dark:text-neutral-200">{price > 0 ? formatIDR(price) + " / Jeep" : "Tarif belum diisi"}</p>
          {bestSeller && <span className="inline-block rounded bg-red-700 px-2 py-0.5 text-xs font-bold text-white"><LocalizedText text={"Best Seller"} /></span>}
        </div>
      </div>

      {/* 2. Tab Bar: Pengelompokan Jelas & Terstruktur */}
      <div className="border-b border-[#e4ebef] dark:border-neutral-800 bg-white dark:bg-neutral-900 px-2 sm:px-4 py-2 flex flex-wrap items-center gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 min-h-11 px-2.5 border-b-2 font-bold text-xs sm:text-sm whitespace-nowrap transition cursor-pointer ${
                isActive
                  ? "border-[#327691] text-[#327691] dark:text-[#8abbd0] bg-[#f8fafc] dark:bg-neutral-800/40 rounded-t-xl"
                  : "border-transparent text-slate-500 hover:text-slate-900 hover:border-slate-300"
              }`}
            >
              <Icon size={16} className={isActive ? "text-[#327691]" : "text-slate-400"} />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* 3. Formulir Konten */}
      <form onSubmit={(event) => {
        const invalid = event.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(":invalid");
        const tab = tabs.find(({ id }) => id === invalid?.closest("[data-editor-tab]")?.getAttribute("data-editor-tab"));
        if (invalid && tab) {
          event.preventDefault();
          setActiveTab(tab.id);
          requestAnimationFrame(() => invalid.reportValidity());
          return;
        }
        void onSave(event);
      }} noValidate className="p-3.5 sm:p-5 space-y-4">
        {/* Hidden inputs untuk field yang tidak sedang aktif di tab saat ini agar form submit lengkap */}
        <input type="hidden" name="service_type" value={String(selected.service_type || "paket_rute")} />
        <input type="hidden" name="terms_version" value={String(selected.terms_version || "v1")} />

        {/* ================= TAB 1: INFORMASI UTAMA & BANNER ================= */}
        <input type="hidden" name="start_point" value={String(selected.start_point ?? "")} />
        <input type="hidden" name="end_point" value={String(selected.end_point ?? "")} />
        <input type="hidden" name="latitude" value={latitude} />
        <input type="hidden" name="longitude" value={longitude} />
        <input type="hidden" name="location_label" value={locationLabel} />
        <div data-editor-tab="info" hidden={activeTab !== "info"} className="space-y-4">

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="flex min-h-11 flex-wrap items-center gap-2 text-sm"><input type="checkbox" name="is_owner_approved" defaultChecked={Boolean(selected.is_owner_approved)} />{" "}<LocalizedText text={"Harga dan layanan disetujui"} /></label>
              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Nama Paket Wisata / Sewa Jeep"} />{" "}<span className="text-rose-500">*</span>
                </label>
                <LocalizedInput
                  type="text"
                  name="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Contoh: SEWA JEEP BALURAN + FOTOGRAFER"
                  required
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-4 py-3 text-sm font-bold text-slate-900 dark:text-neutral-100 outline-none focus:border-[#327691] focus:ring-1 focus:ring-[#327691] transition"
                />
                <span className="text-[11px] text-slate-500">
                  <LocalizedText text={"Judul besar utama di halaman katalog dan pemesanan."} />
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Alamat Halaman / Slug URL"} />{" "}<span className="text-rose-500">*</span>
                </label>
                <div className="flex items-center">
                  <span className="text-xs font-mono bg-slate-100 dark:bg-neutral-800 border border-r-0 border-slate-300 dark:border-neutral-700 px-3 py-2.5 rounded-l-xl text-slate-500">
                    <LocalizedText text={"/sewa/"} />
                  </span>
                  <LocalizedInput
                    type="text"
                    name="slug"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="sewa-jeep-baluran"
                    required
                    className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-r-xl px-3.5 py-2.5 text-xs sm:text-sm font-mono text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                  />
                </div>
                <span className="text-[11px] text-slate-400"><LocalizedText text={"Hanya huruf kecil, angka, dan tanda minus (-)."} /></span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Status Publikasi Produk"} />
                </label>
                <select
                  name="status"
                  defaultValue={String(selected.status || "draft")}
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                >
                  <LocalizedOption value="active" label={"Aktif"} />
                  <LocalizedOption value="draft" label={"Draf"} />
                  <LocalizedOption value="inactive" label={"Nonaktif"} />
                  <LocalizedOption value="archived" label={"Diarsipkan"} />
                </select>

              </div>

              <label className="flex min-h-11 items-center gap-3 self-start rounded-xl border border-slate-200 px-3 text-sm font-semibold dark:border-neutral-700">
                <input type="checkbox" name="is_best_seller" checked={bestSeller} onChange={(event) => setBestSeller(event.target.checked)} className="size-5" />
                <LocalizedText text={"Tampilkan pita Best Seller"} />
              </label>
              {Boolean(selected.id) && <div className="md:col-span-2">
                <Link href={`/admin/warna-armada?kind=${selected.fleet_vehicle_id ? "armada" : "paket"}&id=${encodeURIComponent(String(selected.fleet_vehicle_id ?? selected.id))}`} className={settingsLinkClass}>
                  <Palette size={16} aria-hidden="true" />{" "}<LocalizedText text={"Atur warna Jeep"} />
                </Link>
              </div>}

              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Foto Produk Utama (Cover Image)"} />
                </label>
                <div className="flex flex-col sm:flex-row gap-3 items-start sm:items-center">
                  <LocalizedInput
                    type="text"
                    name="cover_image_url"
                    value={coverUrl}
                    onChange={(e) => setCoverUrl(e.target.value)}
                    placeholder="/images/landing/tour-baluran.jpg"
                    className="w-full min-w-0 flex-1 bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-mono text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                  />
                  <input
                    aria-label="Unggah Foto"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={async (e) => {
                      const url = await onUpload("cover_image_url", e.target.files?.[0]);
                      if (url) setCoverUrl(url);
                    }}
                    className="text-xs text-slate-500 file:mr-2 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-[#e9f3f7] file:text-[#327691] hover:file:bg-[#d0e5ef] cursor-pointer"
                  />
                </div>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Ringkasan / Tagline Singkat"} />
                </label>
                <LocalizedTextarea
                  name="short_description"
                  value={shortDesc}
                  onChange={(e) => setShortDesc(e.target.value)}
                  rows={2}
                  placeholder="Contoh: Eksplor Savana Bekol, Pantai Bama & Spot Satwa Liar bersama Trooper 4x4"
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                />
              </div>
            </div>
        </div>

        {/* ================= TAB 2: TARIF & KAPASITAS ================= */}
        <div data-editor-tab="pricing" hidden={activeTab !== "pricing"} className="space-y-4">

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Tarif Sewa Utama Per Kendaraan (Rp)"} />{" "}<span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center font-bold text-xs text-slate-400">
                    Rp
                  </span>
                  <input
                    type="number"
                    name="base_price"
                    value={price}
                    onChange={(e) => setPrice(Number(e.target.value))}
                    min={100000}
                    step={10000}
                    required
                    className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl pl-10 pr-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                  />
                </div>
                <span className="text-[11px] font-bold text-[#327691]">
                  <LocalizedText text={"Format Rupiah:"} />{" "}{formatIDR(price)}
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Kapasitas Penumpang (Per 1 Mobil Jeep)"} />{" "}<span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type="number"
                    name="passenger_capacity"
                    value={capacity}
                    onChange={(e) => setCapacity(Number(e.target.value))}
                    min={1}
                    max={10}
                    required
                    className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-sm font-black text-slate-900 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                  />
                </div>
                <span className="text-[11px] text-slate-500">
                  <LocalizedText text={"Standar kenyamanan Jeep Trooper: 4 hingga 6 orang penumpang."} />
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Durasi Layanan (Menit)"} />
                </label>
                <input
                  type="number"
                  name="duration_minutes"
                  value={durationMin}
                  onChange={(e) => setDurationMin(Number(e.target.value))}
                  min={60}
                  step={30}
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                />
                <span className="text-[11px] text-slate-500">
                  {durationMin}{" "}<LocalizedText text={"Menit ="} />{" "}<strong>{Math.round(durationMin / 60)}{" "}<LocalizedText text={"Jam Layanan"} /></strong>{" "}<LocalizedText text={"(Ditampilkan di badge durasi)."} />
                </span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Layanan Sopir / Driver Lapangan"} />
                </label>
                <div className="flex items-center gap-3 pt-2">
                  <input
                    type="checkbox"
                    name="driver_included"
                    id="driver_included_check"
                    checked={driverIncluded}
                    onChange={(e) => setDriverIncluded(e.target.checked)}
                    className="w-5 h-5 rounded-md text-[#327691] focus:ring-[#327691] cursor-pointer"
                  />
                  <label htmlFor="driver_included_check" className="text-xs font-bold text-slate-700 dark:text-neutral-300 cursor-pointer">
                    <LocalizedText text={"Termasuk Driver / Sopir Berpengalaman"} />
                  </label>
                </div>
                <span className="text-[11px] text-slate-400">
                  Centang untuk menampilkan badge &apos;Termasuk Driver &amp; BBM&apos;.
                </span>
              </div>
            </div>
        </div>

        {/* ================= TAB 3: JADWAL & KUOTA (PERMINTAAN USER) ================= */}
        <div data-editor-tab="schedule" hidden={activeTab !== "schedule"} className="space-y-4">

            {/* Modul Tambah-Tambah Jam Keberangkatan */}
            <div className="space-y-2" hidden={Boolean(selected.id)}>
              <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider flex items-center gap-1.5">
                <Clock size={14} className="text-[#327691]" />
                <LocalizedText text={"Jam berangkat (WIB)"} />
              </label>
              {!selected.id ? <TimeListEditor
                name="default_start_time"
                initialValue={String(selected.default_start_time || "08:00")}
              /> : <input type="hidden" name="default_start_time" value="08:00" />}
            </div>

        </div>

        {/* ================= TAB 4: RUTE & PENJEMPUTAN ================= */}
        <div data-editor-tab="route" hidden={activeTab !== "route"} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-1.5 md:col-span-2">
                <label htmlFor="trip-route" className="block text-sm font-semibold">
                  <span className="flex items-center gap-2"><MapPin size={16} aria-hidden="true" />{" "}<LocalizedText text={"Lokasi yang tampil di kartu paket"} /></span>
                </label>
                <LocalizedInput
                  type="text"
                  id="trip-route"
                  name="route_name"
                  value={routeName}
                  onChange={(event) => setRouteName(event.target.value)}
                  maxLength={500}
                  placeholder="Contoh: Taman Nasional Baluran"
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-semibold text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                />
                <p className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Teks ini tampil di samping ikon pin, misalnya di beranda."} /></p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="trip-lead-time" className="block text-sm font-semibold">
                  <LocalizedText text={"Minimal pesan sebelum trip (jam)"} />
                </label>
                <input
                  type="number"
                  id="trip-lead-time"
                  name="min_booking_hours"
                  defaultValue={Number(selected.min_booking_hours ?? 24)}
                  min={0}
                  max={72}
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition"
                />
              </div>
            </div>

            {selected.id ? <PickupAreasLink productId={String(selected.id)} /> : <p className="text-sm text-slate-600 dark:text-neutral-400"><LocalizedText text={"Simpan paket untuk mengatur area jemput dan tarif."} /></p>}
            <details className="rounded-xl border border-slate-200 px-3 dark:border-neutral-700" onToggle={(event) => setMapOpen(event.currentTarget.open)}>
              <summary className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold">
                <MapPin size={15} aria-hidden="true" />{" "}<LocalizedText text={"Lokasi di peta katalog"} />
              </summary>
              {activeTab === "route" && mapOpen && <CoordinateMapPicker
                latitude={latitude || String(fallbackCoord.lat)}
                longitude={longitude || String(fallbackCoord.lng)}
                locationLabel={locationLabel || fallbackCoord.label}
                onChange={({ lat, lng, label }) => {
                  setLatitude(lat);
                  setLongitude(lng);
                  setLocationLabel(label);
                }}
              />}
            </details>
        </div>

        {/* ================= TAB 5: FASILITAS & KETENTUAN ================= */}
        <div data-editor-tab="facilities" hidden={activeTab !== "facilities"} className="space-y-4">

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-1.5">
                <label className="block text-xs font-black text-emerald-800 dark:text-emerald-300 uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles size={13} className="text-emerald-600" />
                  <LocalizedText text={"Termasuk"} />
                </label>
                <LocalizedTextarea
                  name="included_facilities"
                  rows={5}
                  defaultValue={
                    Array.isArray(selected.included_facilities)
                      ? selected.included_facilities.join("\n")
                      : ""
                  }
                  placeholder="Contoh per baris:&#10;Kendaraan Jeep Trooper 4x4&#10;Driver berpengalaman&#10;BBM selama trip"
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-emerald-300 dark:border-emerald-800 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-neutral-100 outline-none focus:border-emerald-600 transition leading-relaxed font-medium"
                />
                <span className="text-[11px] text-slate-500"><LocalizedText text={"Satu item per baris."} /></span>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-black text-slate-700 dark:text-neutral-300 uppercase tracking-wider flex items-center gap-1.5">
                  <X size={13} className="text-slate-500" />
                  <LocalizedText text={"Di luar harga"} />
                </label>
                <LocalizedTextarea
                  name="excluded_facilities"
                  rows={5}
                  defaultValue={
                    Array.isArray(selected.excluded_facilities)
                      ? selected.excluded_facilities.join("\n")
                      : ""
                  }
                  placeholder="Contoh per baris:&#10;Tiket masuk wisata&#10;Makan dan pengeluaran pribadi"
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-neutral-100 outline-none focus:border-slate-500 transition leading-relaxed font-medium"
                />
                <span className="text-[11px] text-slate-500"><LocalizedText text={"Satu item per baris."} /></span>
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Deskripsi paket"} />
                </label>
                <LocalizedTextarea
                  name="description"
                  rows={4}
                  defaultValue={String(selected.description || "")}
                  placeholder="Jelaskan daya tarik rute ini, spot foto menarik, keistimewaan Jeep Trooper, dsb."
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition leading-relaxed"
                />
              </div>

              <div className="space-y-1.5 md:col-span-2">
                <label className="block text-xs font-black text-slate-800 dark:text-neutral-200 uppercase tracking-wider">
                  <LocalizedText text={"Ketentuan paket"} />
                </label>
                <LocalizedTextarea
                  name="terms_content"
                  rows={3}
                  defaultValue={String(selected.terms_content ?? "")}
                  placeholder="Informasi persiapan fisik, perlengkapan yang disarankan, atau kebijakan khusus."
                  className="w-full bg-[#f8fafc] dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-slate-800 dark:text-neutral-100 outline-none focus:border-[#327691] transition leading-relaxed"
                />
              </div>
            </div>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="flex items-center gap-2 p-3 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl text-xs sm:text-sm text-rose-700 dark:text-rose-300 font-bold">
            <AlertCircle size={16} className="shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* 4. Footer Form: Tombol Simpan & Batal */}
        {(!selected.id || activeTab !== "schedule") && <div className="pt-4 border-t border-slate-200 dark:border-neutral-800 flex flex-col sm:flex-row items-center justify-end gap-3">
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs sm:text-sm transition cursor-pointer"
            >
              <LocalizedText text={"Batal"} />
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-7 py-2.5 rounded-xl bg-[#327691] hover:bg-[#263b46] active:bg-[#1b2a32] text-white font-extrabold text-xs sm:text-sm shadow-md transition cursor-pointer disabled:opacity-50"
            >
              <Check size={16} strokeWidth={2.5} />
              <span><LocalizedText text={busy ? "Menyimpan Data..." : "Simpan paket"} /></span>
            </button>
          </div>
        </div>}
      </form>
      {activeTab === "schedule" && Boolean(selected.id) && (
        <div className="border-t border-slate-200 p-3.5 sm:p-5 dark:border-neutral-700">
          {selected.status === "active" && selected.is_owner_approved === true && selected.is_sample_data === false ? (
            <ScheduleCalendarManager packageId={String(selected.id)} packageName={String(selected.name)}
              defaultStartTime={departureTimes} onDepartureSaved={setDepartureTimes} />
          ) : <p className="text-sm text-slate-600 dark:text-neutral-300"><LocalizedText text={"Aktifkan paket dan setujui harga serta layanan untuk mengatur jadwal."} /></p>}
        </div>
      )}
    </section>
  );
}
