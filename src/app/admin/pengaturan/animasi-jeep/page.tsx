import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { HeroFleetEditor } from "@/components/admin/HeroFleetEditor";
import { requireAdmin } from "@/lib/auth/helpers";
import { readHeroFleet } from "@/lib/hero-fleet";
import { getLandingSections } from "@/lib/services/content";
import { getHeroFleetSetting } from "@/lib/services/hero-fleet";

export const metadata = { title: "Animasi Jeep Beranda | Admin" };

export default async function HeroFleetSettingsPage() {
  await requireAdmin();
  const [setting, sections] = await Promise.allSettled([getHeroFleetSetting(), getLandingSections()]);
  const hero = sections.status === "fulfilled" ? sections.value.find((section) => section.section_type === "hero") : undefined;
  return <div className="space-y-4">
    <Link href="/admin/pengaturan" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
      <ArrowLeft size={16} aria-hidden="true" />{" "}<LocalizedText text={"Pengaturan Sistem"} />
    </Link>
    <header className="flex flex-wrap items-end justify-between gap-2">
      <div>
        <h1 className="heading-1"><LocalizedText text={"Animasi Jeep Beranda"} /></h1>
        <p className="mt-1 max-w-lg text-sm text-slate-600 dark:text-slate-300"><LocalizedText text={"Pilih warna bawaan atau gunakan foto sendiri. Untuk hasil terbaik, gunakan PNG atau WebP transparan dari sudut depan serong."} /></p>
      </div>
      <Link href="/" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
        <LocalizedText text={"Lihat beranda"} />{" "}<ExternalLink size={15} aria-hidden="true" />
      </Link>
    </header>
    {setting.status === "fulfilled" ? <HeroFleetEditor initial={readHeroFleet(setting.value, hero?.content?.fleet)} />
      : <p role="alert" className="notice-error"><LocalizedText text={"Pengaturan animasi belum dapat dimuat. Muat ulang halaman untuk mencoba lagi."} /></p>}
  </div>;
}
