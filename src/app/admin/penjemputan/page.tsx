import Link from "next/link";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";

const areaSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(400),
  additional_cost: z.coerce.number().int().min(0).max(100_000_000),
});

async function saveArea(productId: string, form: FormData) {
  "use server";
  await requireAdmin();
  const product = idSchema.safeParse(productId);
  if (!product.success) redirect("/admin/penjemputan");
  const url = "/admin/penjemputan?productId=" + product.data;
  const db = await createClient();
  const { data: publication } = await db.from("products").select("slug").eq("id", product.data)
    .eq("is_sample_data", false).maybeSingle();
  if (!publication) redirect(url + "&result=error");
  const rawId = form.get("id") || undefined;
  const operation = form.get("operation");
  if (operation === "remove") {
    const id = idSchema.safeParse(rawId);
    if (!id.success) redirect(url + "&result=error");
    // Historical bookings still reference the original area ID.
    const { data, error } = await db.from("pickup_zones").update({ is_active: false })
      .eq("id", id.data).eq("product_id", product.data).select("id").maybeSingle();
    if (error || !data) redirect(url + "&result=error");
  } else if (operation === "save") {
    const parsed = areaSchema.safeParse({
      id: rawId, name: form.get("name"), description: form.get("description"),
      additional_cost: form.get("additional_cost") ?? "",
    });
    if (!parsed.success) redirect(url + "&result=error");
    const { id, ...values } = parsed.data;
    const result = id
      ? await db.from("pickup_zones").update(values).eq("id", id)
          .eq("product_id", product.data).eq("is_active", true).select("id").maybeSingle()
      : await db.from("pickup_zones").insert({ ...values, product_id: product.data }).select("id").single();
    if (result.error || !result.data) redirect(url + "&result=error");
  } else redirect(url + "&result=error");
  revalidatePath("/admin/penjemputan");
  revalidatePath("/sewa/" + publication.slug);
  redirect(url + "&result=saved");
}

type PickupArea = { id: string; name: string; description: string | null; additional_cost: number };

function AreaForm({ area, action }: { area?: PickupArea; action: (form: FormData) => Promise<void> }) {
  const inputClass = "mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 dark:border-neutral-700";
  return (
    <form action={action} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-900 sm:grid-cols-[minmax(0,1fr)_12rem]">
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

export default async function PickupAreasPage({ searchParams }: {
  searchParams: Promise<{ productId?: string; vehicleId?: string; result?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const db = await createClient();
  const { data: products, error: productError } = await db.from("products").select("id,name,fleet_vehicle_id")
    .eq("is_sample_data", false).order("name");
  const selected = products?.find(({ id, fleet_vehicle_id }) => params.productId
    ? id === params.productId
    : Boolean(params.vehicleId && fleet_vehicle_id === params.vehicleId));
  const { data, error } = selected ? await db.from("pickup_zones")
    .select("id,name,description,additional_cost").eq("product_id", selected.id)
    .eq("is_active", true).order("sort_order").order("name") : { data: [], error: null };

  return (
    <div className="max-w-3xl space-y-4">
      <Link href="/admin/produk" className="inline-flex min-h-11 items-center text-sm font-semibold underline">Tour &amp; Armada</Link>
      <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Area penjemputan</h1>
      <form className="flex flex-wrap items-end gap-2" action="/admin/penjemputan">
        <label className="min-w-0 flex-1 text-sm font-semibold">Publikasi
          <select name="productId" required defaultValue={selected?.id ?? ""} className="mt-1 block min-h-11 w-full rounded-lg border px-2">
            <option value="" disabled>Pilih paket atau armada</option>
            {products?.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button className="min-h-11 rounded-lg bg-[#2c6881] px-3 text-sm font-bold text-white">Tampilkan</button>
      </form>
      {(error || productError || params.result === "error") && <p role="alert" className="notice-error">Area jemput belum dapat dimuat atau disimpan.</p>}
      {params.result === "saved" && <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">Perubahan tersimpan.</p>}
      {selected && !error && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold">{selected.name}</h2>
          <p className="text-sm text-slate-600 dark:text-neutral-300">Tarif ditambahkan per Jeep. Isi Rp 0 untuk penjemputan gratis.</p>
          {data?.map((area) => <details key={area.id} className="rounded-xl border border-slate-200 p-3 dark:border-neutral-800">
            <summary className="cursor-pointer font-semibold">{area.name} · {area.additional_cost === 0 ? "Gratis" : "+Rp " + area.additional_cost.toLocaleString("id-ID")}</summary>
            <div className="mt-3"><AreaForm area={area} action={saveArea.bind(null, selected.id)} /></div>
          </details>)}
          <AreaForm action={saveArea.bind(null, selected.id)} />
        </section>
      )}
    </div>
  );
}
