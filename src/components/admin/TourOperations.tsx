import Link from "next/link";
import { CalendarDays, Layers, Package } from "lucide-react";
import type { ReactNode } from "react";

const sections = [
  { id: "katalog", href: "/admin/produk", label: "Katalog paket", hint: "Kelola paket, tarif, dan warna", Icon: Package },
  { id: "jadwal", href: "/admin/jadwal", label: "Jadwal katalog", hint: "Atur jadwal tiap publikasi", Icon: CalendarDays },
  { id: "kapasitas", href: "/admin/jadwal?view=kapasitas", label: "Unit untuk paket", hint: "Tentukan armada yang kompatibel", Icon: Layers },
] as const;

export function TourOperations({ active, children }: {
  active: (typeof sections)[number]["id"];
  children: ReactNode;
}) {
  return (
    <div className="space-y-5 sm:space-y-6">
      <header>
        <h1 className="heading-1">Tour &amp; Armada</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300">Kelola katalog, jadwal, dan unit yang melayani setiap paket.</p>
      </header>
      <nav aria-label="Pengaturan Tour dan Armada" className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
        {sections.map(({ id, href, label, hint, Icon }) => (
          <Link key={id} href={href} aria-current={active === id ? "page" : undefined}
            className={`flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 transition sm:flex-row sm:items-start sm:gap-3 ${active === id ? "border-[#327691] bg-[#e9f3f7] text-[#204d61] dark:bg-slate-800 dark:text-sky-100" : "border-slate-200 bg-white text-slate-800 hover:border-[#327691] dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"}`}>
            <Icon className="size-5 shrink-0 text-[#327691] dark:text-sky-300" aria-hidden="true" />
            <span className="min-w-0"><strong className="block text-sm leading-tight">{label}</strong><span className="mt-1 hidden text-xs leading-snug text-slate-600 sm:block dark:text-neutral-300">{hint}</span></span>
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
