import Link from "next/link";
import { CalendarDays, Layers, Package } from "lucide-react";
import type { ReactNode } from "react";

const sections = [
  { id: "katalog", href: "/admin/produk", label: "Katalog paket", Icon: Package },
  { id: "jadwal", href: "/admin/jadwal", label: "Jadwal katalog", Icon: CalendarDays },
  { id: "kapasitas", href: "/admin/jadwal?view=kapasitas", label: "Unit untuk paket", Icon: Layers },
] as const;

export function TourOperations({ active, children }: {
  active: (typeof sections)[number]["id"];
  children: ReactNode;
}) {
  return (
    <div className="space-y-5 sm:space-y-6">
      <header>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Tour &amp; Armada</h1>
      </header>
      <nav aria-label="Pengaturan Tour dan Armada" className="grid grid-cols-3 gap-2">
        {sections.map(({ id, href, label, Icon }) => (
          <Link key={id} href={href} aria-current={active === id ? "page" : undefined}
            className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-1 rounded-xl border p-2 text-center transition sm:flex-row sm:gap-2 ${active === id ? "border-[#327691] bg-[#e9f3f7] text-[#204d61] dark:bg-slate-800 dark:text-sky-100" : "border-slate-200 bg-white text-slate-800 hover:border-[#327691] dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-100"}`}>
            <Icon className="size-5 shrink-0 text-[#327691] dark:text-sky-300" aria-hidden="true" />
            <span className="text-xs leading-tight font-bold sm:text-sm">{label}</span>
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
