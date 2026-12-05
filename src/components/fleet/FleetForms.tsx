import Image from "next/image";
import Link from "next/link";
import { CarFront, ChevronDown, ClipboardCheck } from "lucide-react";
import { reviewFleetVehicle, saveOwnerVehicle } from "@/app/fleet-actions";
import { formatIDR } from "@/lib/utils/currency";

type VehicleDetails = { name: string; model: string; seats: number; photo: string; description: string; facilities: string; owner_base_price: number; rental_hours: number; driver_included: boolean; sale_price?: number };
export type FleetVehicle = { id: string; draft: VehicleDetails; published: VehicleDetails | null; publication_status: string; rejection_reason: string | null; is_fixture: boolean; ownerName?: string | null; updated_at?: string };
const status: Record<string,string> = { draft: "Draf", pending: "Menunggu peninjauan", published: "Disetujui", rejected: "Ditolak", inactive: "Nonaktif" };
const button = "min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold";
const primary = "min-h-11 rounded-xl bg-amber-400 px-4 text-sm font-semibold text-slate-950";
const input = "min-h-11 w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2";
const panel = "rounded-2xl border border-slate-200 bg-white p-4 dark:border-neutral-700 dark:bg-neutral-900 sm:p-5";
const wibDate = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });

export function FleetForms({ vehicles, admin, result }: { vehicles: FleetVehicle[]; admin?: boolean; result?: string }) {
  const pending = vehicles.filter((vehicle) => vehicle.publication_status === "pending");
  const others = vehicles.filter((vehicle) => vehicle.publication_status !== "pending" && (vehicle.publication_status !== "draft" || !!vehicle.published));
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="heading-1">{admin ? "Publikasi Armada" : "Armada saya"}</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">{admin ? "Tinjau pengajuan Owner, sesuaikan isi katalog, dan tetapkan harga jual sebelum terbit." : "Simpan draf atau ajukan kendaraan untuk ditinjau Admin."}</p>
      </header>
      {result && <p role="status" className="rounded-xl border border-slate-300 px-4 py-3 text-sm">{result === "saved" ? "Perubahan tersimpan." : "Perubahan ditolak. Periksa data dan status publikasi."}</p>}
      {!admin && <details className={panel}><summary className="cursor-pointer font-semibold">Tambah kendaraan</summary><VehicleForm /></details>}
      {admin && (
        <section aria-labelledby="pending-fleet" className="space-y-3">
          <h2 id="pending-fleet" className="flex items-center gap-2 text-lg font-bold"><ClipboardCheck size={19} aria-hidden="true" /> Pengajuan Owner <span className="rounded-full bg-amber-100 px-2 py-0.5 text-sm text-amber-900">{pending.length}</span></h2>
          {pending.length ? pending.map((vehicle) => <VehicleReviewCard key={vehicle.id} vehicle={vehicle} admin />) : <p className={panel + " text-sm"}>Belum ada pengajuan yang menunggu peninjauan.</p>}
        </section>
      )}
      <section className="space-y-3" aria-label={admin ? "Riwayat publikasi" : "Daftar kendaraan"}>
        {admin && <h2 className="text-lg font-bold">Armada dan riwayat publikasi</h2>}
        {(admin ? others : vehicles).map((vehicle) => <VehicleReviewCard key={vehicle.id} vehicle={vehicle} admin={admin} />)}
        {(admin ? others : vehicles).length === 0 && <p className={panel + " text-sm"}>Belum ada kendaraan di daftar ini.</p>}
      </section>
    </div>
  );
}

function VehicleReviewCard({ vehicle, admin }: { vehicle: FleetVehicle; admin?: boolean }) {
  const draft = vehicle.draft;
  const pending = vehicle.publication_status === "pending";
  return (
    <details className={"group " + panel}>
      <summary className="flex cursor-pointer list-none items-start gap-3 [&::-webkit-details-marker]:hidden">
        <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-[#e9f3f7] text-[#327691]"><CarFront size={20} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <strong className="block break-words">{draft.name}</strong>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-neutral-300">{draft.model}{admin && <> · Owner: {vehicle.ownerName || "Nama belum tersedia"}</>}</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            <span className={"rounded-full px-2 py-1 text-xs font-semibold " + (pending ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700")}>{status[vehicle.publication_status] ?? vehicle.publication_status}</span>
            {vehicle.is_fixture && <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold text-slate-700">Demo</span>}
          </div>
        </div>
        <ChevronDown size={18} className="mt-1 shrink-0 text-slate-500 transition group-open:rotate-180" aria-hidden="true" />
      </summary>
      {admin && (
        <div className="mt-4 space-y-3 rounded-xl bg-slate-50 p-3 text-sm dark:bg-neutral-800">
          <h3 className="font-bold">{pending ? "Data yang diajukan Owner" : "Ringkasan armada"}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
          <p>Harga dasar Owner <strong className="block">{formatIDR(draft.owner_base_price)}</strong></p>
          <p>Kapasitas dan durasi <strong className="block">{draft.seats} peserta · {draft.rental_hours} jam</strong></p>
          {vehicle.updated_at && <p className="text-xs text-slate-600 dark:text-neutral-300">Diperbarui {wibDate.format(new Date(vehicle.updated_at))} WIB</p>}
          {vehicle.published?.sale_price !== undefined && (
            <p>Harga jual aktif <strong className="whitespace-nowrap">{formatIDR(vehicle.published.sale_price)} <span className="text-xs font-medium">/ Jeep</span></strong></p>
          )}
          </div>
          {pending && <div className="grid gap-3 border-t border-slate-200 pt-3 dark:border-neutral-700 sm:grid-cols-[7rem_1fr]">
            {/^(?:\/images\/[\w/.-]+|https:\/\/[^\s]+)$/.test(draft.photo) && (
              <Image src={draft.photo} alt={`Foto pengajuan ${draft.name}`} width={112} height={76} className="h-19 w-28 rounded-lg object-cover" referrerPolicy="no-referrer" unoptimized />
            )}
            <div className="min-w-0 space-y-1">
              <p className="whitespace-pre-line break-words">{draft.description}</p>
              {draft.facilities && <p className="break-words text-xs text-slate-600 dark:text-neutral-300">Fasilitas: {draft.facilities}</p>}
            </div>
          </div>}
        </div>
      )}
      {vehicle.rejection_reason && <p className="mt-3 text-sm text-red-700 dark:text-red-300">Alasan penolakan: {vehicle.rejection_reason}</p>}
      {vehicle.published && vehicle.publication_status !== "published" && <p className="mt-3 text-sm">Versi yang disetujui sebelumnya masih tampil.</p>}
      {admin && <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 dark:border-neutral-700">
        <h3 className="text-sm font-bold">{pending ? "Edit sebelum publikasi" : "Detail publikasi"}</h3>
        <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={"/admin/warna-armada?kind=armada&id=" + vehicle.id}>Atur warna</Link>
        {vehicle.published && <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={"/admin/penjemputan?vehicleId=" + vehicle.id}>Area jemput</Link>}
      </div>}
      {!admin && <Link className="inline-flex min-h-11 items-center text-sm font-semibold underline" href={"/owner/warna-armada?id=" + vehicle.id}>Atur warna</Link>}
      <VehicleForm vehicle={vehicle} admin={admin} />
    </details>
  );
}

function VehicleForm({ vehicle, admin }: { vehicle?: FleetVehicle; admin?: boolean }) {
  const info = vehicle?.draft;
  return <form action={admin ? reviewFleetVehicle : saveOwnerVehicle} className="mt-4 space-y-4">
    <input type="hidden" name="id" value={vehicle?.id ?? ""} />
    {admin && vehicle?.publication_status !== "pending" && <input type="hidden" name="reason" value="" />}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm"><span>Nama kendaraan</span><input className={input} name="name" required maxLength={100} defaultValue={info?.name} /></label>
      <label className="space-y-1 text-sm"><span>Tipe</span><input className={input} name="model" required maxLength={100} defaultValue={info?.model} /></label>
      <label className="space-y-1 text-sm"><span>Kapasitas peserta</span><input className={input} type="number" name="seats" min={1} max={20} required defaultValue={info?.seats} /></label>
      <label className="space-y-1 text-sm"><span>URL foto</span><input className={input} name="photo" placeholder="/images/trooper-reference.jpg" required defaultValue={info?.photo} /></label>
      <label className="space-y-1 text-sm"><span>Durasi untuk tarif ini (jam)</span><input className={input} type="number" name="rental_hours" min={1} max={72} required defaultValue={info?.rental_hours} /></label>
      <label className="space-y-1 text-sm"><span>Sopir</span><select className={input} name="driver_included" required defaultValue={info ? (info.driver_included ? "yes" : "no") : ""}><option value="">Pilih jenis sewa</option><option value="yes">Dengan sopir</option><option value="no">Lepas kunci</option></select></label>
      {admin ? <p className="self-end text-sm">Harga dasar disepakati <strong>{formatIDR(info?.owner_base_price ?? 0)}</strong></p>
        : <label className="space-y-1 text-sm"><span>Harga dasar Owner (Rp)</span><input className={input} type="number" name="owner_base_price" min={1} max={100000000} required defaultValue={info?.owner_base_price} /></label>}
      {admin && <label className="space-y-1 text-sm"><span>Harga jual (Rp)</span><input className={input} type="number" name="sale_price" min={info?.owner_base_price ?? 1} max={100000000} required defaultValue={vehicle?.published?.sale_price ?? ""} /></label>}
    </div>
    <label className="block space-y-1 text-sm"><span>Fasilitas</span><textarea className={input} name="facilities" maxLength={800} defaultValue={info?.facilities} rows={2} /></label>
    <label className="block space-y-1 text-sm"><span>Deskripsi</span><textarea className={input} name="description" required minLength={10} maxLength={2000} defaultValue={info?.description} rows={3} /></label>
    {admin && vehicle?.publication_status === "pending" && <label className="block space-y-1 text-sm"><span>Alasan jika pengajuan ditolak</span><textarea className={input} name="reason" maxLength={500} rows={2} /></label>}
    <div className="flex flex-wrap gap-2">
      {!admin && <><button className={button} name="operation" value="draft">Simpan draf</button><button className={primary} name="operation" value="submit">Ajukan publikasi</button></>}
      {admin && vehicle?.publication_status === "pending" && <><button className={primary} name="operation" value="approve">Setujui &amp; publikasikan</button><button className={button} name="operation" value="reject" formNoValidate>Tolak</button></>}
      {admin && vehicle?.publication_status === "published" && <button className={primary} name="operation" value="edit">Simpan perubahan</button>}
      {admin && vehicle?.published && <button className={button} name="operation" value="deactivate" formNoValidate>Nonaktifkan</button>}
    </div>
  </form>;
}
