import { LocalizedText, LocalizedInput } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import { fleetColorSettingKey, getFleetColorSettings, type FleetColorTarget } from "@/lib/services/fleet-colors";
import { fleetColorNamePattern, fleetSwatchPattern, maxCustomFleetColors, readFleetColors } from "@/lib/fleet-color-options";

const targetSchema = z.object({ kind: z.enum(["paket", "armada"]), id: idSchema });

async function findTarget(db: Awaited<ReturnType<typeof createClient>>, target: FleetColorTarget) {
  if (target.kind === "armada") {
    const { data, error } = await db.from("fleet_vehicles").select("draft").eq("id", target.id).maybeSingle();
    if (error) throw error;
    const name = (data?.draft as { name?: string } | undefined)?.name;
    return data ? { label: name || "Armada", slug: "armada-" + target.id } : null;
  }
  const { data, error } = await db.from("products").select("name,slug")
    .eq("id", target.id).is("fleet_vehicle_id", null).maybeSingle();
  if (error) throw error;
  return data ? { label: data.name, slug: data.slug } : null;
}

async function saveColors(rawTarget: FleetColorTarget, form: FormData) {
  "use server";
  const admin = await requireAdmin();
  const parsed = targetSchema.safeParse(rawTarget);
  if (!parsed.success) notFound();
  const target = parsed.data;
  const db = await createClient();
  const subject = await findTarget(db, target);
  if (!subject) notFound();
  const url = `/admin/warna-armada?kind=${target.kind}&id=${target.id}`;
  const settings = await getFleetColorSettings(target).catch(() => null);
  if (!settings) redirect(url + "&result=error");
  const name = String(form.get("newColor") ?? "").trim().replace(/\s+/g, " ");
  const swatch = String(form.get("swatch") ?? "");
  if (name && (!fleetColorNamePattern.test(name) || !fleetSwatchPattern.test(swatch) ||
      settings.custom.length >= maxCustomFleetColors ||
      settings.options.some((color) => color.name.toLowerCase() === name.toLowerCase()))) {
    redirect(url + "&result=invalid");
  }
  const available = readFleetColors(form.getAll("colors"))
    .filter((name) => settings.options.some((color) => color.name === name));
  if (name) available.push(name);
  const custom = name ? [...settings.custom, { name, swatch }] : settings.custom;
  const { error } = await db.from("site_settings").upsert({
    key: fleetColorSettingKey(target), value: { available, custom }, category: "general",
    updated_by: admin.id, updated_at: new Date().toISOString(),
  }, { onConflict: "key" });
  if (error) redirect(url + "&result=error");
  revalidatePath("/sewa/" + subject.slug);
  redirect(url + "&result=saved");
}

export default async function FleetColorAdminPage({ searchParams }: {
  searchParams: Promise<{ kind?: string; id?: string; result?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const parsed = targetSchema.safeParse(params);
  if (!parsed.success) notFound();
  const target = parsed.data;
  const db = await createClient();
  const subject = await findTarget(db, target);
  if (!subject) notFound();
  const settings = await getFleetColorSettings(target).catch(() => null);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href={target.kind === "armada" ? "/admin/armada" : "/admin/produk"} className="inline-flex min-h-11 items-center text-sm font-semibold underline"><LocalizedText text={"Kembali ke daftar"} /></Link>
      <h1 className="heading-1"><LocalizedText text={"Pilihan warna"} /></h1>
      <p className="text-sm">{subject.label}{" "}<LocalizedText text={"· Centang warna yang boleh diminta Buyer."} /></p>
      {params.result === "saved" && <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300"><LocalizedText text={"Pilihan warna tersimpan."} /></p>}
      {(!settings || params.result === "error") && <p role="alert" className="notice-error"><LocalizedText text={"Pengaturan warna belum dapat"} />{" "}<LocalizedText text={!settings ? "dimuat" : "disimpan"} />.</p>}
      {params.result === "invalid" && <p role="alert" className="notice-error"><LocalizedText text={"Gunakan nama warna unik hingga 30 karakter. Maksimal"} />{" "}{maxCustomFleetColors}{" "}<LocalizedText text={"warna tambahan."} /></p>}
      {settings && <form action={saveColors.bind(null, target)} className="space-y-4">
        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="sr-only"><LocalizedText text={"Warna yang tersedia"} /></legend>
          {settings.options.map((color) => (
            <label key={color.name} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold">
              <input type="checkbox" name="colors" value={color.name} defaultChecked={settings.available.includes(color.name)} />
              <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-slate-400" style={{ backgroundColor: color.swatch }} />
              {color.label}
            </label>
          ))}
        </fieldset>
        {settings.custom.length < maxCustomFleetColors && (
          <fieldset className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 rounded-xl border border-slate-300 p-3 text-sm dark:border-neutral-700">
            <legend className="px-1 font-semibold"><LocalizedText text={"Tambah warna"} /></legend>
            <label className="grid gap-1"><LocalizedText text={"Nama warna"} />
              <LocalizedInput name="newColor" maxLength={30} placeholder="Contoh: Biru tua" className="min-h-11 w-full rounded-lg border px-2" />
            </label>
            <label className="grid gap-1"><LocalizedText text={"Contoh"} />
              <input type="color" name="swatch" defaultValue="#327691" className="h-11 w-14 rounded-lg border p-1" />
            </label>
          </fieldset>
        )}
        <button className="min-h-11 rounded-xl bg-amber-400 px-4 text-sm font-bold text-slate-950"><LocalizedText text={"Simpan pilihan"} /></button>
      </form>}
    </div>
  );
}
