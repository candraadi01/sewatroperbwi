import Link from "next/link";
import { requireOwner } from "@/lib/auth/helpers";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { formatIDR } from "@/lib/utils/currency";
import { createClient } from "@/lib/supabase/server";
import { OwnerPayoutClient } from "./OwnerPayoutClient";

export const metadata = {
  title: "Tarik Tunai / Pencairan Saldo | Sewa Trooper Banyuwangi",
  description: "Formulir pencairan saldo pendapatan pemilik armada Trooper.",
};

export default async function OwnerTarikDanaPage() {
  const user = await requireOwner("/owner/tarik-dana");
  const db = await createClient();

  const live = midtransIsLive();
  const balance = await db.rpc("get_my_fleet_balance", { p_mode: live ? "production" : "sandbox" });
  if (balance.error) return <p className="notice-error">Saldo belum dapat dimuat.</p>;
  const wallet = balance.data as { pending: number; available: number; reserved: number; transferred: number; unreconciled: number };

  // Ambil riwayat penarikan dana owner dari database
  const { data: rawRequests } = await db
    .from("payout_requests")
    .select("*")
    .eq("owner_id", user.id)
    .order("requested_at", { ascending: false });

  // Ambil data rekening default dari user metadata
  const { data: authUser } = await db.auth.getUser();
  const metadata = authUser?.user?.user_metadata || {};

  const prefill = {
    bankName: metadata.bank_name || "BCA (Bank Central Asia)",
    accountNumber: metadata.account_number || "",
    accountHolder: metadata.account_holder || user.fullName || "",
  };

  return (
    <div className="space-y-7 font-sans max-w-4xl">
      {/* Header */}
      <div className="pb-4 border-b border-[#e4ebef]">
        <Link href="/owner" className="text-xs font-bold text-[#327691] hover:underline">
          ← Kembali ke Dashboard Pemilik
        </Link>
        <h1 className="heading-1 mt-2">Tarik Tunai / Pencairan Saldo</h1>
        <p className="text-sm text-neutral-500 mt-1">
          Cairkan saldo pendapatan sewa armada Trooper Anda ke rekening bank yang terdaftar.
        </p>
      </div>

      {!live && <p className="rounded-xl bg-amber-100 p-3 text-sm text-amber-950">SIMULASI. Saldo Sandbox tidak dapat dicairkan sebagai uang nyata.</p>}
      {wallet.unreconciled > 0 && <p className="text-sm text-slate-600">Riwayat sebelumnya masih perlu direkonsiliasi.</p>}
      <dl className="grid gap-2 rounded-xl border p-4 text-sm sm:grid-cols-3">
        <div><dt>Pendapatan tertunda</dt><dd>{formatIDR(wallet.pending)}</dd></div>
        <div><dt>Dalam pencairan</dt><dd>{formatIDR(wallet.reserved)}</dd></div>
        <div><dt>Sudah diproses</dt><dd>{formatIDR(wallet.transferred)}</dd></div>
      </dl>
      <OwnerPayoutClient
        availableBalance={wallet.available}
        initialRequests={rawRequests || []}
        prefill={prefill}
      />
    </div>
  );
}
