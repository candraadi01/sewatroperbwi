import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, CalendarDays, CarFront, ReceiptText, Wallet } from "lucide-react";
import { OwnerBalanceStats, type OwnerBalance } from "@/components/fleet/OwnerBalanceStats";
import { requireOwner } from "@/lib/auth/helpers";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { createClient } from "@/lib/supabase/server";
import { formatIDR } from "@/lib/utils/currency";

const links = [
  { href: "/owner/armada", label: "Armada saya", detail: "Publikasi dan pengaturan Jeep", icon: CarFront },
  { href: "/owner/jadwal", label: "Jadwal katalog", detail: "Ketersediaan tiap armada", icon: CalendarDays },
  { href: "/owner/transaksi", label: "Riwayat transaksi", detail: "Pesanan armada Anda", icon: ReceiptText },
];

export default async function OwnerDashboard() {
  const user = await requireOwner("/owner");
  const db = await createClient();
  const live = midtransIsLive();
  const mode = live ? "production" : "sandbox";
  const { data, error } = await db.rpc("get_my_fleet_balance", { p_mode: mode });
  const wallet = data as OwnerBalance | null;
  return (
    <div className="mx-auto max-w-6xl space-y-4 sm:space-y-6">
      <div className="grid gap-3 sm:gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(16rem,1fr)]">
        <header className="relative isolate flex min-h-52 flex-col justify-end overflow-hidden rounded-3xl bg-[#183943] p-5 text-white sm:min-h-64 sm:p-8">
          <Image src="/images/landing/hero-trooper-baluran-hd.webp" alt="" fill sizes="(min-width: 1280px) 750px, 100vw" className="-z-20 object-cover object-center" />
          <div className="absolute inset-0 -z-10 bg-linear-to-tr from-[#0d232e]/95 via-[#123341]/80 to-[#142632]/20" />
          <h1 className="max-w-lg wrap-break-word text-2xl leading-tight font-extrabold tracking-tight sm:text-4xl"><LocalizedText text={"Halo,"} />{" "}{user.fullName || "Mitra Trooper"}</h1>
          <p className="mt-2 text-sm text-white/90 sm:text-base"><LocalizedText text={"Kelola armada dan pantau pendapatan sewa Anda."} /></p>
        </header>
        <section aria-labelledby="saldo-owner" className="flex flex-col items-start justify-between gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6 dark:border-neutral-800 dark:bg-neutral-900">
          <div className="flex w-full items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id="saldo-owner" className="text-sm font-semibold text-slate-600 dark:text-neutral-300"><LocalizedText text={"Saldo tersedia"} /></h2>
              {wallet && !error ? <p className="mt-1 wrap-break-word text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl">{formatIDR(wallet.available)}</p>
                : <p role="alert" className="mt-1 text-sm"><LocalizedText text={"Saldo belum dapat dimuat."} /></p>}
              {!live && <p className="mt-1 text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Saldo uji coba"} /></p>}
            </div>
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#e7f2f6] text-[#255f74] dark:bg-sky-950 dark:text-sky-200"><Wallet size={22} aria-hidden="true" /></div>
          </div>
          <Link href="/owner/tarik-dana" className="inline-flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-[#256278] px-4 text-sm font-bold text-white hover:bg-[#1b4d60] sm:w-auto"><LocalizedText text={"Tarik tunai"} />{" "}<ArrowUpRight size={16} aria-hidden="true" /></Link>
        </section>
      </div>
      {wallet && !error && <OwnerBalanceStats wallet={wallet} />}
      <nav aria-labelledby="owner-shortcuts" className="space-y-3">
        <h2 id="owner-shortcuts" className="text-base font-bold sm:text-lg"><LocalizedText text={"Kelola operasional"} /></h2>
        <div className="grid gap-2.5 min-[420px]:grid-cols-2 lg:grid-cols-3 sm:gap-3">
          {links.map(({ href, label, detail, icon: Icon }) => (
            <Link key={href} href={href} className="group flex min-h-[4.75rem] items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-xs transition-colors hover:border-[#327691] hover:bg-sky-50/60 dark:border-neutral-800 dark:bg-neutral-900 dark:hover:border-sky-500 dark:hover:bg-sky-950/40">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e7f2f6] text-[#255f74] dark:bg-sky-950 dark:text-sky-200"><Icon size={19} aria-hidden="true" /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-bold">{label}</span><span className="mt-0.5 block text-xs text-slate-600 dark:text-neutral-300">{detail}</span></span>
              <ArrowUpRight className="shrink-0 text-[#327691] dark:text-sky-300" size={15} aria-hidden="true" />
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}
