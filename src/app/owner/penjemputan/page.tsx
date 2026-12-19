import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { saveOwnerPickupSettings } from "@/app/owner-fleet-settings-actions";
import { requireOwner } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { idSchema } from "@/lib/validations/requests";
import { AreaForm } from "@/components/fleet/PickupAreaForm";

async function saveArea(vehicleId: string, form: FormData) {
  "use server";
  const result = await saveOwnerPickupSettings(vehicleId,form);
  redirect("/owner/penjemputan?vehicleId=" + encodeURIComponent(vehicleId) + "&result=" + result);
}
export default async function OwnerPickupPage({ searchParams }: { searchParams: Promise<{vehicleId?: string; result?: string}> }) {
  const owner = await requireOwner("/owner/armada");
  const params = await searchParams;
  const id = idSchema.safeParse(params.vehicleId);
  if (!id.success) notFound();
  const db = await createClient();
  const { data: vehicle } = await db.from("fleet_vehicles").select("id").eq("id",id.data).eq("owner_id",owner.id).not("published","is",null).maybeSingle();
  if (!vehicle) notFound();
  const { data: product } = await db.from("products").select("id,name").eq("fleet_vehicle_id",id.data).eq("status","active").eq("is_sample_data",false).maybeSingle();
  if (!product) notFound();
  const { data, error } = await db.from("pickup_zones").select("id,name,description,additional_cost").eq("product_id",product.id).eq("is_active",true).order("sort_order").order("name");
  const action = saveArea.bind(null,id.data);
  return <div className="max-w-3xl space-y-4">
    <Link href="/owner/armada" className="inline-flex min-h-11 items-center text-sm font-semibold underline"><LocalizedText text={"Kembali ke armada"} /></Link>
    <h1 className="text-2xl font-extrabold"><LocalizedText text={"Lokasi penjemputan"} /></h1>
    <h2 className="text-lg font-bold">{product.name}</h2>
    <p className="text-sm text-slate-600"><LocalizedText text={"Atur pilihan lokasi dan biaya tambahan per Jeep. Isi Rp 0 untuk penjemputan gratis."} /></p>
    {params.result === "saved" && <p role="status" className="text-sm text-emerald-700"><LocalizedText text={"Perubahan tersimpan."} /></p>}
    {(error || params.result === "error") && <p role="alert" className="notice-error"><LocalizedText text={"Lokasi penjemputan belum dapat dimuat atau disimpan."} /></p>}
    {!error && <section className="space-y-3">{data?.map(area => <details key={area.id} className="rounded-xl border border-slate-200 p-3"><summary className="cursor-pointer font-semibold">{area.name} · {area.additional_cost === 0 ? "Gratis" : "+Rp " + area.additional_cost.toLocaleString("id-ID")}</summary><div className="mt-3"><AreaForm area={area} action={action} /></div></details>)}<AreaForm action={action} /></section>}
  </div>;
}
