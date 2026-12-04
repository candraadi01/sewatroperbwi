import Link from "next/link";
import { requireOwner } from "@/lib/auth/helpers";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { createClient } from "@/lib/supabase/server";
import { formatIDR } from "@/lib/utils/currency";

const links = [
  { href: "/owner/armada", label: "Kelola armada" },
  { href: "/owner/jadwal", label: "Kalender kendaraan" },
  { href: "/owner/transaksi", label: "Riwayat booking" },
  { href: "/owner/tarik-dana", label: "Pencairan dana" },
];

export default async function OwnerDashboard() {
  const user = await requireOwner("/owner");
  const db = await createClient();
  const mode = midtransIsLive() ? "production" : "sandbox";
  const { data, error } = await db.rpc("get_my_fleet_balance", { p_mode: mode });
  const wallet = data as { pending: number; available: number; reserved: number; transferred: number } | null;
  return <section className="mx-auto max-w-4xl space-y-5">
    <header><h1 className="heading-1 break-words">Halo, {user.fullName || "Owner"}</h1>
      {mode === "sandbox" && <p className="mt-2 text-sm font-semibold">Saldo simulasi Sandbox</p>}</header>
    {error || !wallet ? <p role="alert">Saldo belum dapat dimuat.</p> : <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-slate-300 p-4 text-sm sm:grid-cols-4">
      <div><dt>Tertunda</dt><dd className="font-bold">{formatIDR(wallet.pending)}</dd></div>
      <div><dt>Tersedia</dt><dd className="font-bold">{formatIDR(wallet.available)}</dd></div>
      <div><dt>Dalam pencairan</dt><dd className="font-bold">{formatIDR(wallet.reserved)}</dd></div>
      <div><dt>Sudah diproses</dt><dd className="font-bold">{formatIDR(wallet.transferred)}</dd></div>
    </dl>}
    <nav aria-label="Menu Owner" className="grid grid-cols-1 gap-2 min-[400px]:grid-cols-2">
      {links.map((link) => <Link key={link.href} href={link.href} className="flex min-h-11 items-center rounded-xl border border-slate-300 p-3 font-semibold hover:border-amber-500">{link.label}</Link>)}
    </nav>
  </section>;
}
