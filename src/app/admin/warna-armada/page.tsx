import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import { fleetColorSettingKey, type FleetColorTarget } from "@/lib/services/fleet-colors";
import { fleetColors, fleetColorDisplay, readFleetColors } from "@/lib/fleet-color-options";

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
  const colors = readFleetColors(form.getAll("colors"));
  const { error } = await db.from("site_settings").upsert({
    key: fleetColorSettingKey(target), value: colors, category: "general",
    updated_by: admin.id, updated_at: new Date().toISOString(),
  }, { onConflict: "key" });
  const url = `/admin/warna-armada?kind=${target.kind}&id=${target.id}`;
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
  const { data, error } = await db.from("site_settings").select("value")
    .eq("key", fleetColorSettingKey(target)).maybeSingle();
  const available = readFleetColors(data?.value);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href={target.kind === "armada" ? "/admin/armada" : "/admin/produk"} className="inline-flex min-h-11 items-center text-sm font-semibold underline">Kembali ke daftar</Link>
      <h1 className="heading-1">Pilihan warna ? {subject.label}</h1>
      <p className="text-sm">Centang warna yang boleh dipilih untuk {target.kind} ini. Warna lain tampil sebagai tidak tersedia. Admin tetap mengonfirmasi kendaraan untuk tanggal yang diajukan.</p>
      {params.result === "saved" && <p role="status" className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">Pilihan warna tersimpan.</p>}
      {(error || params.result === "error") && <p role="alert" className="notice-error">Pengaturan warna belum dapat {error ? "dimuat" : "disimpan"}.</p>}
      {!error && <form action={saveColors.bind(null, target)} className="space-y-4">
        <fieldset className="grid grid-cols-2 gap-3">
          <legend className="sr-only">Warna yang tersedia</legend>
          {fleetColors.map((color) => (
            <label key={color} className="flex min-h-12 cursor-pointer items-center gap-2 rounded-xl border border-slate-300 px-3 text-sm font-semibold">
              <input type="checkbox" name="colors" value={color} defaultChecked={available.includes(color)} />
              <span aria-hidden="true" className="size-4 shrink-0 rounded-full border border-slate-400" style={{ backgroundColor: fleetColorDisplay[color].swatch }} />
              {fleetColorDisplay[color].label}
            </label>
          ))}
        </fieldset>
        <button className="min-h-11 rounded-xl bg-amber-400 px-4 text-sm font-bold text-slate-950">Simpan pilihan</button>
      </form>}
    </div>
  );
}
