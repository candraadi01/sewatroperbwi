import { reviewFleetVehicle, saveOwnerVehicle } from "@/app/fleet-actions";
import { formatIDR } from "@/lib/utils/currency";

type VehicleDetails = { name: string; model: string; seats: number; photo: string; description: string; facilities: string; owner_base_price: number; rental_hours: number; driver_included: boolean; sale_price?: number };
export type FleetVehicle = { id: string; draft: VehicleDetails; published: VehicleDetails | null; publication_status: string; rejection_reason: string | null; is_fixture: boolean };
const status: Record<string,string> = { draft: "Draf", pending: "Menunggu peninjauan", published: "Disetujui", rejected: "Ditolak", inactive: "Nonaktif" };
const button = "min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold";
const primary = "min-h-11 rounded-xl bg-amber-400 px-4 text-sm font-semibold text-slate-950";
const input = "w-full rounded-xl border border-slate-300 bg-transparent px-3 py-2";

export function FleetForms({ vehicles, admin, result }: { vehicles: FleetVehicle[]; admin?: boolean; result?: string }) {
  return <div className="mx-auto max-w-5xl space-y-5">
    <header><h1 className="heading-1">{admin ? "Publikasi armada" : "Armada saya"}</h1>
      <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{admin ? "Tinjau pengajuan dan tetapkan harga jual." : "Simpan draf atau ajukan kendaraan untuk peninjauan Admin."}</p>
    </header>
    {result && <p role="status" className="rounded-xl border border-slate-300 px-4 py-3 text-sm">{result === "saved" ? "Perubahan tersimpan." : "Perubahan ditolak. Periksa data dan status publikasi."}</p>}
    {!admin && <details className="rounded-2xl border border-slate-300 p-4"><summary className="cursor-pointer font-semibold">Tambah kendaraan</summary><VehicleForm /></details>}
    {vehicles.length ? vehicles.map(vehicle => <details key={vehicle.id} className="rounded-2xl border border-slate-300 p-4">
      <summary className="cursor-pointer"><strong>{vehicle.draft.name}</strong><span className="ml-2 text-sm">{status[vehicle.publication_status]}</span>{vehicle.is_fixture && <span className="ml-2 text-xs font-bold text-amber-700">SIMULASI</span>}</summary>
      {vehicle.rejection_reason && <p className="mt-3 text-sm text-red-700">Alasan penolakan: {vehicle.rejection_reason}</p>}
      {vehicle.published && vehicle.publication_status !== "published" && <p className="mt-3 text-sm">Versi yang disetujui sebelumnya masih tampil.</p>}
      <VehicleForm vehicle={vehicle} admin={admin} />
    </details>) : <p className="rounded-xl border border-dashed border-slate-300 p-5 text-sm">Belum ada kendaraan.</p>}
  </div>;
}

function VehicleForm({ vehicle, admin }: { vehicle?: FleetVehicle; admin?: boolean }) {
  const info = vehicle?.draft;
  return <form action={admin ? reviewFleetVehicle : saveOwnerVehicle} className="mt-4 space-y-4">
    <input type="hidden" name="id" value={vehicle?.id ?? ""} />
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="space-y-1 text-sm"><span>Nama kendaraan</span><input className={input} name="name" required maxLength={100} defaultValue={info?.name} /></label>
      <label className="space-y-1 text-sm"><span>Tipe</span><input className={input} name="model" required maxLength={100} defaultValue={info?.model} /></label>
      <label className="space-y-1 text-sm"><span>Kapasitas peserta</span><input className={input} type="number" name="seats" min={1} max={20} required defaultValue={info?.seats} /></label>
      <label className="space-y-1 text-sm"><span>URL foto</span><input className={input} name="photo" placeholder="/images/trooper-reference.jpg" required defaultValue={info?.photo} /></label>
      <label className="space-y-1 text-sm"><span>Durasi untuk tarif ini (jam)</span><input className={input} type="number" name="rental_hours" min={1} max={72} required defaultValue={info?.rental_hours} /></label>
      <label className="space-y-1 text-sm"><span>Sopir</span><select className={input} name="driver_included" required defaultValue={info ? (info.driver_included ? "yes" : "no") : ""}><option value="">Pilih jenis sewa</option><option value="yes">Dengan sopir</option><option value="no">Lepas kunci</option></select></label>
      {admin ? <p className="self-end text-sm">Harga dasar disepakati <strong>{formatIDR(info?.owner_base_price ?? 0)}</strong></p>
        : <label className="space-y-1 text-sm"><span>Harga dasar Owner (Rp)</span><input className={input} type="number" name="owner_base_price" min={1} max={100000000} required defaultValue={info?.owner_base_price} /></label>}
      {admin && <label className="space-y-1 text-sm"><span>Harga jual (Rp)</span><input className={input} type="number" name="sale_price" min={info?.owner_base_price ?? 1} max={100000000} defaultValue={vehicle?.published?.sale_price ?? ""} /></label>}
    </div>
    <label className="block space-y-1 text-sm"><span>Fasilitas</span><textarea className={input} name="facilities" maxLength={800} defaultValue={info?.facilities} rows={2} /></label>
    <label className="block space-y-1 text-sm"><span>Deskripsi</span><textarea className={input} name="description" required minLength={10} maxLength={2000} defaultValue={info?.description} rows={3} /></label>
    {admin && <label className="block space-y-1 text-sm"><span>Alasan penolakan</span><textarea className={input} name="reason" maxLength={500} rows={2} /></label>}
    <div className="flex flex-wrap gap-2">
      {!admin && <><button className={button} name="operation" value="draft">Simpan draf</button><button className={primary} name="operation" value="submit">Ajukan publikasi</button></>}
      {admin && vehicle?.publication_status === "pending" && <><button className={primary} name="operation" value="approve">Setujui</button><button className={button} name="operation" value="reject" formNoValidate>Tolak</button></>}
      {admin && vehicle?.publication_status === "published" && <button className={primary} name="operation" value="edit">Simpan perubahan</button>}
      {admin && vehicle?.published && <button className={button} name="operation" value="deactivate" formNoValidate>Nonaktifkan</button>}
    </div>
  </form>;
}
