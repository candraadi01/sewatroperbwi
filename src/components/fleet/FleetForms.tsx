import { LocalizedText, LocalizedInput, LocalizedOption } from "@/lib/i18n/LocalizedText";
import Image from "next/image";
import type { ReactNode } from "react";
import Link from "next/link";
import { CalendarDays, CarFront, ChevronDown, ClipboardCheck, Clock3, MapPin, Palette, Pencil, Plus, Users } from "lucide-react";
import { reviewFleetVehicle, saveOwnerVehicle, requestOwnerFleetPrice } from "@/app/fleet-actions";
import { formatIDR } from "@/lib/utils/currency";
import { InitialFleetSchedule } from "./InitialFleetSchedule";
import { OwnerFleetDialog } from "./OwnerFleetDialog";
import { TimeListEditor } from "@/components/admin/TimeListEditor";
import { FleetPhotoInput } from "./FleetPhotoInput";
import { getFleetColorSettings } from "@/lib/services/fleet-colors";
import { readFleetColorSettings } from "@/lib/fleet-color-options";

type VehicleDetails = { name: string; model: string; seats: number; photo: string; description: string; facilities: string; owner_base_price: number; rental_hours: number; driver_included: boolean; sale_price?: number;
  service_kind?: "harian" | "paket_rute"; route_name?: string; short_description?: string; excluded_facilities?: string; departure_times?: string; min_booking_hours?: number; gallery?: string };
export type FleetVehicle = { id: string; draft: VehicleDetails; published: VehicleDetails | null; publication_status: string; rejection_reason: string | null; is_fixture: boolean; ownerName?: string | null; ownerEmail?: string | null; ownerActive?: boolean; catalogReady?: boolean; updated_at?: string };
const status: Record<string,string> = { draft: "Draf", pending: "Menunggu peninjauan", published: "Terbit", rejected: "Ditolak", inactive: "Nonaktif" };
const tones: Record<string, string> = {
  pending: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200",
  published: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  rejected: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200",
};
const neutral = "bg-slate-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-200";
const button = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold hover:bg-slate-100 dark:border-neutral-700 dark:hover:bg-neutral-800";
const compactButton = "inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-xl border border-slate-300 px-1 text-xs font-semibold hover:bg-slate-100 dark:border-neutral-700 dark:hover:bg-neutral-800";
const primary = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-4 text-sm font-bold text-white hover:bg-[#23566c]";
const danger = button + " text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40";
const input = "min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 dark:border-neutral-700 dark:bg-neutral-900";
const card = "min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-neutral-700 dark:bg-neutral-900";
const panel = card + " p-4 sm:p-5";
const cardGrid = "grid items-start gap-3 md:grid-cols-2 sm:gap-4";
const wibDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });

export function FleetForms({ vehicles, admin, result, ownerFilter }: { vehicles: FleetVehicle[]; admin?: boolean; result?: string; ownerFilter?: ReactNode }) {
  if (!admin) return <OwnerFleet vehicles={vehicles} result={result} />;
  const pending = vehicles.filter((vehicle) => vehicle.publication_status === "pending");
  const others = vehicles.filter((vehicle) => vehicle.publication_status !== "pending" && (vehicle.publication_status !== "draft" || !!vehicle.published));
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="heading-1"><LocalizedText text={"Publikasi Armada"} /></h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300"><LocalizedText text={"Tinjau pengajuan Owner, sesuaikan isi katalog, dan tetapkan harga jual sebelum terbit."} /></p>
      </header>
      {ownerFilter}
      {result && <p role="status" className="rounded-xl border border-slate-300 px-4 py-3 text-sm"><LocalizedText text={result === "saved" ? "Perubahan tersimpan." : "Perubahan ditolak. Periksa data dan status publikasi."} /></p>}
      <section aria-labelledby="pending-fleet" className="space-y-3">
        <h2 id="pending-fleet" className="flex items-center gap-2 text-lg font-bold"><ClipboardCheck size={19} aria-hidden="true" /><LocalizedText text={"Pengajuan Owner"} />{" "}<span className="rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-900">{pending.length}</span></h2>
        {pending.length ? <div className={cardGrid}>{pending.map((vehicle) => <VehicleReviewCard key={vehicle.id} vehicle={vehicle} />)}</div>
          : <p className={panel + " text-sm"}><LocalizedText text={"Belum ada pengajuan yang menunggu peninjauan."} /></p>}
      </section>
      <section className="space-y-3" aria-label="Riwayat publikasi">
        <h2 className="text-lg font-bold"><LocalizedText text={"Armada dan riwayat publikasi"} /></h2>
        {others.length ? <div className={cardGrid}>{others.map((vehicle) => <VehicleReviewCard key={vehicle.id} vehicle={vehicle} />)}</div>
          : <p className={panel + " text-sm"}><LocalizedText text={"Belum ada kendaraan di daftar ini."} /></p>}
      </section>
    </div>
  );
}

function VehiclePhoto({ photo, sizes, className }: { photo: string; sizes: string; className: string }) {
  return (
    <div className={`relative grid shrink-0 place-items-center overflow-hidden bg-[#e9f3f7] text-[#327691] dark:bg-slate-800 dark:text-sky-300 ${className}`}>
      {/^(?:\/images\/[\w/.-]+|https:\/\/[^\s]+)$/.test(photo)
        ? <Image src={photo} alt="" fill sizes={sizes} className="object-cover" referrerPolicy="no-referrer" unoptimized />
        : <CarFront size={24} aria-hidden="true" />}
    </div>
  );
}

function OwnerFleet({ vehicles, result }: { vehicles: FleetVehicle[]; result?: string }) {
  return (
    <section className="mx-auto max-w-6xl space-y-3 sm:space-y-4" aria-labelledby="owner-fleet-title">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 id="owner-fleet-title" className="text-2xl font-extrabold tracking-tight sm:text-3xl"><LocalizedText text={"Armada saya"} /></h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">{vehicles.length}<LocalizedText text={"kendaraan ·"} />{" "}{vehicles.filter((vehicle) => vehicle.published).length}<LocalizedText text={"terbit"} /></p>
        </div>
        <OwnerFleetDialog key={vehicles.length} title="Ajukan paket atau armada" invalid={result === "invalid"} trigger={<><Plus size={17} aria-hidden="true" /><LocalizedText text={"Tambah publikasi"} /></>} className={primary}><VehicleForm /></OwnerFleetDialog>
      </header>
      {result && <p role="status" className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm dark:border-neutral-800 dark:bg-neutral-900"><LocalizedText text={result === "saved" ? "Perubahan tersimpan." : "Perubahan belum tersimpan. Periksa data armada."} /></p>}
      {vehicles.length ? <div className="grid gap-2.5 min-[370px]:grid-cols-2 sm:gap-4 xl:grid-cols-3">
        {vehicles.map((vehicle) => {
          const { published } = vehicle;
          const draft = published ?? vehicle.draft;
          const pricePending = published && vehicle.publication_status === "pending" && vehicle.draft.owner_base_price !== published.owner_base_price;
          return <article key={vehicle.id} className={`${card} flex flex-col`}>
            <VehiclePhoto photo={draft.photo} sizes="(min-width: 1280px) 340px, (min-width: 370px) 50vw, 100vw" className="aspect-[16/9] w-full" />
            <div className="flex flex-1 flex-col gap-2 p-2.5 sm:gap-3 sm:p-4">
              <div className="min-w-0">
                <span className={`inline-block rounded-full px-2 py-1 text-[10px] leading-tight font-bold sm:text-xs ${tones[published ? "published" : vehicle.publication_status] ?? neutral}`}>{published ? "Terbit" : status[vehicle.publication_status] ?? vehicle.publication_status}</span>
                {pricePending && <span className="ml-1 inline-block rounded-full bg-amber-100 px-2 py-1 text-xs font-semibold text-amber-900"><LocalizedText text={"Harga menunggu Admin"} /></span>}
                <h2 className="mt-1.5 wrap-break-word text-sm leading-tight font-extrabold sm:text-lg">{draft.name}</h2>
                <p className="mt-0.5 wrap-break-word text-xs text-slate-600 dark:text-neutral-300">{draft.model}</p>
              </div>
              <p className="flex items-center gap-1 text-xs text-slate-600 dark:text-neutral-300"><Users size={13} className="shrink-0" aria-hidden="true" /> {draft.seats}<LocalizedText text={"peserta"} />{" "}<span aria-hidden="true">·</span> {draft.rental_hours}<LocalizedText text={"jam"} /></p>
              <div className="mt-auto"><p className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Harga dasar"} /></p><p className="wrap-break-word text-sm font-extrabold tabular-nums sm:text-base">{formatIDR(draft.owner_base_price)}</p></div>
              {vehicle.rejection_reason && <p className="wrap-break-word rounded-lg bg-rose-50 p-2 text-xs text-rose-900 dark:bg-rose-950 dark:text-rose-200">{vehicle.rejection_reason}</p>}
              <div className="grid grid-cols-2 gap-1.5 border-t border-slate-100 pt-2 dark:border-neutral-800">
                <OwnerFleetDialog key={vehicle.updated_at} vehicleId={vehicle.id} published={!!published} scheduleTriggerClass={compactButton} title={`Edit ${draft.name}`} invalid={result === "invalid"} trigger={<><Pencil size={14} className="shrink-0" aria-hidden="true" /><LocalizedText text={"Edit"} /></>} className={`inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-[#2c6881] px-1 text-xs font-bold text-white hover:bg-[#23566c] `}>
                  {pricePending && <p className="mt-3 text-sm text-slate-600 dark:text-neutral-300"><LocalizedText text={"Armada tetap tayang. Perubahan harga yang diajukan menunggu keputusan Admin."} /></p>}
                  <VehicleForm vehicle={vehicle} />
                </OwnerFleetDialog>
                {published && <OwnerFleetDialog title="Ajukan perubahan harga" trigger="Ajukan perubahan harga" className={compactButton + " col-span-2"}>
                  <form action={requestOwnerFleetPrice} className="mt-4 space-y-3">
                    <input type="hidden" name="id" value={vehicle.id} />
                    <p className="text-sm"><LocalizedText text={"Harga dasar aktif"} />{" "}<strong>{formatIDR(published.owner_base_price)}</strong></p>
                    {vehicle.publication_status === "pending" && <p className="text-sm text-amber-700"><LocalizedText text={"Usulan menunggu Admin:"} />{" "}{formatIDR(vehicle.draft.owner_base_price)}</p>}
                    <label className="block text-sm"><LocalizedText text={"Harga dasar baru (Rp)"} /><input className={input} name="price" type="number" min={1} max={100000000} required defaultValue={vehicle.publication_status === "pending" ? vehicle.draft.owner_base_price : undefined} /></label>
                    <p className="text-xs text-slate-600"><LocalizedText text={"Harga aktif tetap berlaku sampai Admin menyetujui usulan."} /></p>
                    <button className={primary}><LocalizedText text={"Kirim pengajuan harga"} /></button>
                  </form>
                </OwnerFleetDialog>}
              </div>
            </div>
          </article>;
        })}
      </div> : <p className={panel + " text-sm"}><LocalizedText text={"Belum ada kendaraan. Tambahkan armada pertama Anda."} /></p>}
    </section>
  );
}

function VehicleReviewCard({ vehicle }: { vehicle: FleetVehicle }) {
  const draft = vehicle.draft;
  const pending = vehicle.publication_status === "pending";
  const priceChange = pending && vehicle.published && vehicle.draft.owner_base_price !== vehicle.published.owner_base_price;
  const vehicleId = encodeURIComponent(vehicle.id);
  const salePrice = vehicle.published?.sale_price;
  return (
    <article id={"publication-"+vehicle.id} className={card + " scroll-mt-24 " + (pending ? " border-amber-300 dark:border-amber-800" : "")}>
      <div className="space-y-3 p-3.5 sm:p-4">
        <div className="flex items-start gap-3">
          <VehiclePhoto photo={draft.photo} sizes="(max-width: 640px) 80px, 112px" className="aspect-[4/3] w-20 rounded-xl sm:w-28" />
          <div className="min-w-0 flex-1">
            <h3 className="wrap-break-word text-base font-bold sm:text-lg">{draft.name}</h3>
            <p className="text-sm wrap-break-word text-slate-600 dark:text-neutral-300">{draft.model}</p>
            <div className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-xs dark:bg-neutral-800">
              <p className="font-semibold text-[#255b70] dark:text-sky-300"><LocalizedText text="Pemilik armada"/></p>
              <p className="mt-0.5 wrap-break-word font-bold">{vehicle.ownerName || "Owner"}</p>
              {vehicle.ownerEmail && <p className="wrap-break-word text-slate-600 dark:text-neutral-300">{vehicle.ownerEmail}</p>}
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className={"rounded-full px-2 py-1 text-xs font-semibold " + (tones[vehicle.publication_status] ?? neutral)}>{status[vehicle.publication_status] ?? vehicle.publication_status}</span>
              {vehicle.is_fixture && <span className={"rounded-full px-2 py-1 text-xs font-semibold " + neutral}><LocalizedText text="Demo · khusus pengujian" /></span>}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-neutral-300">
          <span className="inline-flex items-center gap-1"><Users size={14} aria-hidden="true" /> {draft.seats}<LocalizedText text={"peserta"} /></span>
          <span className="inline-flex items-center gap-1"><Clock3 size={14} aria-hidden="true" /> {draft.rental_hours}<LocalizedText text={"jam"} /></span>
          <span><LocalizedText text={draft.driver_included ? "Dengan sopir" : "Lepas kunci"} /></span>
        </div>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(7.5rem,1fr))] gap-2 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-neutral-800">
          <div><dt className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={pending && vehicle.published ? "Harga dasar diajukan" : "Harga dasar"} /></dt><dd className="text-sm font-bold">{formatIDR(draft.owner_base_price)}</dd></div>
          {pending && vehicle.published && <div><dt className="text-xs text-slate-600"><LocalizedText text={"Harga dasar aktif"} /></dt><dd className="text-sm font-bold">{formatIDR(vehicle.published.owner_base_price)}</dd></div>}
          {salePrice !== undefined && <div><dt className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Harga jual aktif"} /></dt><dd className="text-sm font-bold">{formatIDR(salePrice)}</dd></div>}
        </dl>
        {vehicle.published && vehicle.publication_status !== "published" && <p className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Versi yang disetujui sebelumnya masih tampil."} /></p>}
        {vehicle.rejection_reason && <p className="rounded-xl bg-red-50 p-2.5 text-xs text-red-800 dark:bg-red-950/40 dark:text-red-200"><LocalizedText text={"Alasan penolakan:"} />{" "}{vehicle.rejection_reason}</p>}
        {vehicle.published && <p className="text-xs font-semibold text-slate-600 dark:text-neutral-300"><LocalizedText text={vehicle.is_fixture ? "Publikasi demo hanya tersedia untuk pengujian." : vehicle.ownerActive === false ? "Tidak tayang karena akun Owner tidak aktif." : vehicle.catalogReady === false ? "Publikasi belum tersinkron ke katalog." : "Tayang di katalog publik."}/></p>}
        <div className="flex flex-wrap gap-2">
          {vehicle.published && !vehicle.is_fixture && vehicle.ownerActive !== false && vehicle.catalogReady !== false && <Link href={`/sewa/armada-${vehicle.id}`} className={button}><LocalizedText text="Lihat katalog publik"/></Link>}
          {vehicle.published && <Link className={button} href={`/admin/jadwal?vehicle=${vehicleId}`}><CalendarDays size={16} aria-hidden="true" /><LocalizedText text={"Jadwal"} /></Link>}
          <Link className={button} href={`/admin/warna-armada?kind=armada&id=${vehicleId}`}><Palette size={16} aria-hidden="true" /><LocalizedText text={"Atur warna"} /></Link>
          {vehicle.published && <Link className={button} href={`/admin/penjemputan?vehicleId=${vehicleId}`}><MapPin size={16} aria-hidden="true" /><LocalizedText text={"Area jemput"} /></Link>}
        </div>
      </div>
      <details className="group border-t border-slate-100 dark:border-neutral-800">
        <summary className={`${pending ? "bg-amber-50 text-amber-950 hover:bg-amber-100 dark:bg-amber-950/45 dark:text-amber-100" : "bg-slate-50 text-[#255b70] hover:bg-sky-50 dark:bg-neutral-800 dark:text-sky-200"} flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 px-3.5 text-sm font-bold sm:px-4 [&::-webkit-details-marker]:hidden`}>
          <LocalizedText text={priceChange ? "Tinjau perubahan harga" : pending ? "Tinjau pengajuan" : vehicle.publication_status === "published" ? "Edit publikasi" : "Detail pengajuan"} />
          <ChevronDown size={17} className="shrink-0 transition group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
        </summary>
        <div className="px-3.5 pb-4 sm:px-4">
          {vehicle.updated_at && <p className="mt-3 text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Diperbarui"} />{" "}{wibDate.format(new Date(vehicle.updated_at))} WIB</p>}
          <VehicleForm vehicle={vehicle} admin />
        </div>
      </details>
    </article>
  );
}

async function VehicleForm({ vehicle, admin }: { vehicle?: FleetVehicle; admin?: boolean }) {
  const info = !admin && vehicle?.published ? vehicle.published : vehicle?.draft;
  const colors = vehicle ? await getFleetColorSettings({ kind: "armada", id: vehicle.id }).catch(() => null) : readFleetColorSettings(["putih", "hijau"]);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(new Date());
  const readOnly = admin && vehicle?.publication_status !== "pending" && vehicle?.publication_status !== "published";
  return <form action={admin ? reviewFleetVehicle : saveOwnerVehicle} className="mt-4 space-y-4">
    <input type="hidden" name="id" value={vehicle?.id ?? ""} />
    {admin && vehicle?.publication_status !== "pending" && <input type="hidden" name="reason" value="" />}
    <fieldset disabled={readOnly} className="min-w-0 grid gap-3 sm:grid-cols-2">
      <h3 className="font-bold sm:col-span-2"><LocalizedText text={"Informasi publikasi"} /></h3>
      <label className="space-y-1 text-sm"><span><LocalizedText text={"Nama paket atau armada"} /></span><input className={input} name="name" required maxLength={100} defaultValue={info?.name} /></label>
      <input type="hidden" name="model" value={info?.model ?? "Jeep Trooper"} />
      {info?.service_kind && <input type="hidden" name="service_kind" value={info.service_kind} />}
      <label className="space-y-1 text-sm"><span><LocalizedText text={"Destinasi / rute"} /></span><LocalizedInput className={input} name="route_name" maxLength={500} placeholder="Kawah Ijen, Baluran (kosongkan untuk sewa rute bebas)" defaultValue={info?.route_name} /></label>
      <div className="sm:col-span-2"><FleetPhotoInput admin={Boolean(admin)} photo={info?.photo ?? ""} gallery={info?.gallery ?? ""} /></div>
      {colors && (admin || !vehicle) && <div className="space-y-2 sm:col-span-2">
        <input type="hidden" name="color_selection" value="1" />
        <p className="text-sm font-semibold"><LocalizedText text={"Warna armada yang tersedia"} /></p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">{colors.options.map(color => <label key={color.name} className="flex min-h-11 items-center gap-2 rounded-xl border border-slate-300 px-2 text-sm">
          <input type="checkbox" name="colors" value={color.name} defaultChecked={colors.available.includes(color.name)} />
          <span className="size-4 shrink-0 rounded-full border border-slate-400" style={{ backgroundColor: color.swatch }} />{color.label}
        </label>)}</div>
      </div>}
      <input type="hidden" name="short_description" value={info?.short_description ?? ""} />
      <h3 className="border-t border-slate-200 pt-3 font-bold sm:col-span-2"><LocalizedText text={"Tarif & kapasitas"} /></h3>
      <label className="space-y-1 text-sm"><span><LocalizedText text={"Kapasitas peserta per Jeep"} /></span><input className={input} type="number" name="seats" min={1} max={20} required defaultValue={info?.seats ?? 6} /><span className="block text-xs text-slate-600"><LocalizedText text={"Jumlah maksimal penumpang dalam satu Jeep, di luar sopir. Contoh 4–6 orang, sesuai kursi yang tersedia."} /></span></label>
      <label className="space-y-1 text-sm"><span><LocalizedText text={"Durasi sewa (jam)"} /></span><input className={input} type="number" name="rental_hours" min={1} max={72} required defaultValue={info?.rental_hours} /></label>
      <label className="space-y-1 text-sm"><span><LocalizedText text={"Layanan sopir"} /></span><select className={input} name="driver_included" required defaultValue={info ? (info.driver_included ? "yes" : "no") : ""}><LocalizedOption value="" label={"Pilih jenis sewa"} /><LocalizedOption value="yes" label={"Dengan sopir"} /><LocalizedOption value="no" label={"Lepas kunci"} /></select></label>
      {admin ? <p className="self-end text-sm"><LocalizedText text={"Harga dasar disepakati"} />{" "}<strong>{formatIDR(info?.owner_base_price ?? 0)}</strong></p>
        : vehicle?.published ? <div className="text-sm"><input type="hidden" name="owner_base_price" value={vehicle.published.owner_base_price} /><p><LocalizedText text={"Harga dasar disepakati"} /></p><strong>{formatIDR(vehicle.published.owner_base_price)}</strong><p className="text-xs text-slate-600"><LocalizedText text={"Terkunci. Gunakan Ajukan perubahan harga."} /></p></div> : <label className="space-y-1 text-sm"><span><LocalizedText text={"Harga dasar Owner (Rp)"} /></span><input className={input} type="number" name="owner_base_price" min={1} max={100000000} required defaultValue={info?.owner_base_price} /></label>}
      {admin && <label className="space-y-1 text-sm"><span><LocalizedText text={"Harga jual (Rp)"} /></span><input className={input} type="number" name="sale_price" min={info?.owner_base_price ?? 1} max={100000000} required defaultValue={vehicle?.published?.sale_price ?? ""} /></label>}
      <h3 className="border-t border-slate-200 pt-3 font-bold sm:col-span-2"><LocalizedText text={"Jadwal keberangkatan"} /></h3>
      <div className="sm:col-span-2"><p className="mb-1 text-sm"><LocalizedText text={"Jam keberangkatan (WIB)"} /></p><TimeListEditor name="departure_times" initialValue={info?.departure_times ?? "08:00"} compact /></div>
      <input type="hidden" name="min_booking_hours" value={info?.min_booking_hours ?? 24} />
      {!admin && !vehicle && <InitialFleetSchedule today={today} />}
      {admin && <div className="space-y-3 rounded-xl border border-slate-200 p-3 sm:col-span-2">
        <p className="text-sm font-semibold"><LocalizedText text={"Ketersediaan tanggal (opsional)"} /></p>
        <p className="text-xs text-slate-600"><LocalizedText text={"Atur satu hari atau rentang hingga 91 hari. Kosongkan tanggal jika belum perlu mengubah jadwal."} /></p>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="min-w-0 text-sm"><LocalizedText text={"Mulai"} /><input className={input} type="date" name="schedule_start" min={today} /></label>
          <label className="min-w-0 text-sm"><LocalizedText text={"Sampai"} /><input className={input} type="date" name="schedule_end" min={today} /></label>
        </div>
        <label className="block text-sm"><LocalizedText text={"Status"} /><select className={input} name="schedule_kind"><LocalizedOption value="available" label={"Tersedia"} /><LocalizedOption value="offline" label={"Tidak tersedia - disewa di luar situs"} /><LocalizedOption value="personal" label={"Tidak tersedia - keperluan pribadi"} /><LocalizedOption value="maintenance" label={"Tidak tersedia - perawatan"} /></select></label>
        <label className="block text-sm"><LocalizedText text={"Catatan (opsional)"} /><input className={input} name="schedule_note" maxLength={500} /></label>
        {vehicle?.published && <Link className="inline-flex items-center gap-2 text-sm font-semibold underline" href={admin ? `/admin/jadwal?vehicle=${vehicle.id}` : `/owner/armada?vehicle=${vehicle.id}#jadwal-armada`}><CalendarDays size={16} /><LocalizedText text={"Buka kalender bulanan"} /></Link>}
      </div>}
      <h3 className="border-t border-slate-200 pt-3 font-bold sm:col-span-2"><LocalizedText text={"Fasilitas & deskripsi"} /></h3>
      <label className="block space-y-1 text-sm"><span><LocalizedText text={"Termasuk harga (satu per baris)"} /></span><textarea className={input} name="facilities" maxLength={800} defaultValue={info?.facilities} rows={3} /></label>
      <label className="block space-y-1 text-sm"><span><LocalizedText text={"Di luar harga (satu per baris)"} /></span><textarea className={input} name="excluded_facilities" maxLength={800} defaultValue={info?.excluded_facilities} rows={3} /></label>
      <label className="block space-y-1 text-sm sm:col-span-2"><span><LocalizedText text={"Deskripsi lengkap"} /></span><textarea className={input} name="description" required minLength={10} maxLength={2000} defaultValue={info?.description} rows={4} /></label>
      {!admin && <p className="sm:col-span-2 text-xs text-slate-600"><LocalizedText text={"Harga jual disetujui Admin. Pengaturan warna, penjemputan, dan jadwal tersedia di menu Edit."} /></p>}
    </fieldset>
    {admin && vehicle?.publication_status === "pending" && <label className="block space-y-1 text-sm"><span><LocalizedText text={"Alasan jika pengajuan ditolak"} /></span><textarea className={input} name="reason" maxLength={500} rows={2} /></label>}
    <div className="flex flex-wrap gap-2">
      {!admin && vehicle?.published && <button className={primary} name="operation" value="owner_edit"><LocalizedText text={"Simpan perubahan"} /></button>}
      {!admin && !vehicle?.published && <><button className={button} name="operation" value="draft"><LocalizedText text={"Simpan draf"} /></button><button className={primary} name="operation" value="submit"><LocalizedText text={"Ajukan publikasi"} /></button></>}
      {admin && vehicle?.publication_status === "pending" && <><button className={primary} name="operation" value="approve"><LocalizedText text={vehicle.published && vehicle.draft.owner_base_price !== vehicle.published.owner_base_price ? "Setujui perubahan harga" : "Setujui & publikasikan"} /></button><button className={danger} name="operation" value="reject" formNoValidate><LocalizedText text={"Tolak"} /></button></>}
      {admin && vehicle?.publication_status === "published" && <button className={primary} name="operation" value="edit"><LocalizedText text={"Simpan perubahan"} /></button>}
      {admin && vehicle?.published && <button className={danger} name="operation" value="deactivate" formNoValidate><LocalizedText text={"Nonaktifkan"} /></button>}
    </div>
  </form>;
}
