import type { FormEventHandler } from "react";

type PickupArea = { id: string; name: string; description: string | null; additional_cost: number };

export function AreaForm({ area, action, onSubmit }: { area?: PickupArea; action?: (form: FormData) => Promise<void>; onSubmit?: FormEventHandler<HTMLFormElement> }) {
  const inputClass = "mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 dark:border-neutral-700";
  return (
    <form action={action} onSubmit={onSubmit} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900 sm:grid-cols-[minmax(0,1fr)_12rem]">
      {area && <input type="hidden" name="id" value={area.id} />}
      <label className="text-sm font-semibold">Nama area
        <input name="name" required maxLength={100} defaultValue={area?.name} placeholder="Contoh: Pelabuhan Ketapang" className={inputClass} />
      </label>
      <label className="text-sm font-semibold">Tambahan per Jeep (Rp)
        <input name="additional_cost" required type="number" min={0} max={100_000_000}
          defaultValue={area?.additional_cost ?? 0} className={inputClass} />
      </label>
      <label className="text-sm font-semibold sm:col-span-2">Catatan (opsional)
        <input name="description" maxLength={400} defaultValue={area?.description ?? ""} className={inputClass} />
      </label>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <button name="operation" value="save" className="min-h-11 rounded-lg bg-[#2c6881] px-4 text-sm font-bold text-white">{area ? "Simpan" : "Tambah area"}</button>
        {area && <button name="operation" value="remove" formNoValidate className="min-h-11 rounded-lg border border-rose-300 px-4 text-sm font-semibold text-rose-700 dark:text-rose-300">Hapus dari publikasi</button>}
      </div>
    </form>
  );
}
