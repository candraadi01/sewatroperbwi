import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import { getFleetColorSettings } from "@/lib/services/fleet-colors";
import { fleetColorNamePattern, fleetSwatchPattern, maxCustomFleetColors, readFleetColors } from "@/lib/fleet-color-options";

async function saveOwnerColors(vehicleId: string, form: FormData) {
  "use server";
  await requireOwner("/owner/armada");
  const id = idSchema.safeParse(vehicleId);
  if (!id.success) notFound();
  const settings = await getFleetColorSettings({ kind: "armada", id: id.data }).catch(() => null);
  const url = "/owner/warna-armada?id=" + id.data;
  if (!settings) redirect(url + "&result=error");
  const chosen = readFleetColors(form.getAll("colors"))
    .filter((name) => settings.options.some((option) => option.name === name));
  const db = await createClient();
  const name = String(form.get("newColor") ?? "").trim().replace(/\s+/g, " ");
  const swatch = String(form.get("swatch") ?? "");
  if (name && (!fleetColorNamePattern.test(name) || !fleetSwatchPattern.test(swatch) || settings.custom.length >= maxCustomFleetColors || settings.options.some(color => color.name.toLowerCase() === name.toLowerCase()))) redirect(url + "&result=invalid");
  const { error } = name
    ? await db.rpc("owner_add_fleet_color", { p_vehicle: id.data, p_colors: chosen, p_name: name, p_swatch: swatch })
    : await db.rpc("owner_set_fleet_colors", { p_vehicle: id.data, p_colors: chosen });
  if (error) redirect(url + "&result=error");
  revalidatePath("/sewa/armada-" + id.data);
  redirect(url + "&result=saved");
}

export default async function OwnerFleetColors({ searchParams }: {
  searchParams: Promise<{ id?: string; result?: string }>;
}) {
  const owner = await requireOwner("/owner/armada");
  const params = await searchParams;
  const id = idSchema.safeParse(params.id);
  if (!id.success) notFound();
  const db = await createClient();
  const { data: vehicle } = await db.from("fleet_vehicles").select("draft")
    .eq("id", id.data).eq("owner_id", owner.id).maybeSingle();
  if (!vehicle) notFound();
  const settings = await getFleetColorSettings({ kind: "armada", id: id.data }).catch(() => null);

  return (
    <div className="max-w-xl space-y-4">
      <Link href="/owner/armada" className="inline-flex min-h-11 items-center text-sm font-semibold underline">Kembali ke armada</Link>
      <h1 className="text-2xl font-extrabold">Warna Jeep · {vehicle.draft?.name || "Armada"}</h1>
      <p className="text-sm">Centang warna yang dapat dipilih Buyer.</p>
      {params.result === "saved" && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">Pilihan tersimpan.</p>}
      {(!settings || params.result === "error") && <p role="alert" className="notice-error">Pilihan warna belum dapat dimuat atau disimpan.</p>}
      {params.result === "invalid" && <p role="alert" className="notice-error">Gunakan nama warna unik, maksimal 30 karakter dan 12 warna tambahan.</p>}
      {settings && <form action={saveOwnerColors.bind(null, id.data)} className="space-y-4">
        <fieldset className="grid grid-cols-2 gap-2">
          <legend className="sr-only">Warna Jeep</legend>
          {settings.options.map((option) => (
            <label key={option.name} className="flex min-h-12 items-center gap-2 rounded-xl border px-3 text-sm font-semibold">
              <input type="checkbox" name="colors" value={option.name} defaultChecked={settings.available.includes(option.name)} />
              <span aria-hidden="true" className="size-4 shrink-0 rounded-full border" style={{ backgroundColor: option.swatch }} />
              {option.label}
            </label>
          ))}
        </fieldset>
        {settings.custom.length < maxCustomFleetColors && <fieldset className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-xl border p-3 text-sm">
          <legend className="px-1 font-semibold">Tambah warna custom</legend>
          <label className="grid gap-1">Nama warna<input name="newColor" maxLength={30} placeholder="Contoh: Biru tua" className="min-h-11 w-full rounded-lg border px-2" /></label>
          <label className="grid gap-1">Warna<input type="color" name="swatch" defaultValue="#327691" className="h-11 w-14 rounded-lg border p-1" /></label>
        </fieldset>}
        <button className="min-h-11 rounded-xl bg-[#2c6881] px-4 text-sm font-bold text-white">Simpan pilihan</button>
      </form>}
    </div>
  );
}
