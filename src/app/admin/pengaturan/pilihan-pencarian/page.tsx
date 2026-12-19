import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/auth/helpers";
import { getPassengerOptions, passengerOptionsKey, passengerOptionsSchema } from "@/lib/services/search-options";
import { createClient } from "@/lib/supabase/server";

const pagePath = "/admin/pengaturan/pilihan-pencarian";

async function savePassengerOptions(form: FormData) {
  "use server";
  const admin = await requireAdmin();
  const raw = String(form.get("counts") ?? "").trim().slice(0, 1200);
  const parsed = passengerOptionsSchema.safeParse(raw.split(/[\s,]+/).map(Number));
  if (!parsed.success) redirect(pagePath + "?hasil=invalid");
  const db = await createClient();
  const { error } = await db.from("site_settings").upsert({
    key: passengerOptionsKey,
    value: [...new Set(parsed.data)].sort((a, b) => a - b),
    category: "appearance",
    updated_by: admin.id,
    updated_at: new Date().toISOString(),
  }, { onConflict: "key" });
  if (error) redirect(pagePath + "?hasil=error");
  revalidatePath("/");
  revalidatePath("/sewa");
  redirect(pagePath + "?hasil=saved");
}

export default async function SearchOptionsPage({ searchParams }: { searchParams: Promise<{ hasil?: string }> }) {
  await requireAdmin();
  const [counts, { hasil }] = await Promise.all([getPassengerOptions(), searchParams]);
  return <div className="max-w-2xl space-y-4">
    <Link href="/admin/pengaturan" className="inline-flex min-h-11 items-center text-sm font-semibold text-sky-800 dark:text-sky-200"><LocalizedText text={"Kembali ke pengaturan"} /></Link>
    <h1 className="heading-1"><LocalizedText text={"Pilihan pencarian"} /></h1>
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-neutral-700 dark:bg-neutral-900">
      <h2 className="text-lg font-bold"><LocalizedText text={"Jumlah peserta"} /></h2>
      <form action={savePassengerOptions} className="space-y-3">
        <label className="block text-sm font-semibold"><LocalizedText text={"Angka yang tampil saat mencari"} />
          <textarea name="counts" required maxLength={1200} rows={3} defaultValue={counts.join(", ")} aria-describedby="count-help" className="mt-1.5 w-full rounded-xl border border-slate-300 bg-transparent p-3" key={counts.join(",")} />
        </label>
        <p id="count-help" className="text-sm text-slate-600 dark:text-slate-300"><LocalizedText text={"Tambah, ubah, atau hapus angka dari 1 sampai 200. Pisahkan dengan koma, misalnya 1, 2, 4, 8, 12."} /></p>
        {hasil && <p role="status" className="text-sm font-semibold"><LocalizedText text={hasil === "saved" ? "Pilihan peserta tersimpan." : hasil === "invalid" ? "Isi minimal satu pilihan berupa angka 1 sampai 200." : "Pilihan belum dapat disimpan."} /></p>}
        <button className="min-h-11 w-full rounded-xl bg-[#256278] px-4 text-sm font-bold text-white sm:w-auto"><LocalizedText text={"Simpan pilihan"} /></button>
      </form>
    </section>
    <section className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 dark:border-neutral-700 dark:bg-neutral-900">
      <div><h2 className="text-lg font-bold"><LocalizedText text={"Destinasi wisata"} /></h2><p className="text-sm text-slate-600 dark:text-slate-300"><LocalizedText text={"Destinasi aktif tampil pada pencarian."} /></p></div>
      <Link href="/admin/destinasi" className="inline-flex min-h-11 items-center rounded-xl border px-3 text-sm font-bold"><LocalizedText text={"Kelola destinasi"} /></Link>
    </section>
  </div>;
}
