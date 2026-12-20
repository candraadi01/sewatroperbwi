import { LocalizedText, LocalizedOption } from "@/lib/i18n/LocalizedText";
import type { getAdminFleetOwnership } from "@/lib/services/admin-fleet-ownership";

export function FleetOwnerFilter({owners,selected,action,includeAdmin=false,status}: {
  owners:Awaited<ReturnType<typeof getAdminFleetOwnership>>["owners"];
  selected:string; action:string; includeAdmin?:boolean; status?:string;
}) {
  return <form action={action} className="flex flex-wrap items-end gap-2 rounded-2xl border border-slate-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900 sm:p-4">
    {status && <input type="hidden" name="status" value={status}/>}
    <label className="min-w-0 flex-1 text-sm font-semibold"><LocalizedText text="Pemilik publikasi"/>
      <select name="owner" defaultValue={selected} className="mt-1 block min-h-11 w-full rounded-xl border border-slate-300 px-3 text-sm dark:border-neutral-700 dark:bg-neutral-800">
        <LocalizedOption value="" label="Semua pemilik"/>
        {includeAdmin && <LocalizedOption value="admin" label="Paket Admin"/>}
        {[...owners.values()].sort((a,b)=>(a.full_name??"").localeCompare(b.full_name??"")).map(owner=><option key={owner.id} value={owner.id}>{owner.full_name || owner.email} · {owner.email}</option>)}
      </select>
    </label>
    <button className="min-h-11 rounded-xl bg-[#2c6881] px-4 text-sm font-bold text-white"><LocalizedText text="Tampilkan"/></button>
  </form>;
}
