import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { Building2, Info, Wallet } from "lucide-react";
import { OwnerBalanceStats, type OwnerBalance } from "@/components/fleet/OwnerBalanceStats";
import { requireOwner } from "@/lib/auth/helpers";
import { midtransIsLive } from "@/lib/midtrans/mode";
import { formatIDR } from "@/lib/utils/currency";
import { getOwnerPayoutAccount } from "@/lib/owner-payout-account";
import { createClient } from "@/lib/supabase/server";
import { OwnerPayoutClient } from "./OwnerPayoutClient";

export const metadata = {
  title: "Tarik Tunai | Sewa Trooper Banyuwangi",
  description: "Formulir pencairan saldo pendapatan pemilik armada Trooper.",
};

export default async function OwnerTarikDanaPage() {
  const user = await requireOwner("/owner/tarik-dana");
  const db = await createClient();

  const live = midtransIsLive();
  const mode = live ? "production" : "sandbox";
  const [balance, history, { data: authUser }] = await Promise.all([
    db.rpc("get_my_fleet_balance", { p_mode: mode }),
    db.from("payout_requests").select("id,amount,bank_name,account_number,account_holder,status,admin_notes,transfer_proof_url,requested_at,payment_environment")
      .eq("owner_id", user.id)
      .order("requested_at", { ascending: false }),
    db.auth.getUser(),
  ]);
  if (balance.error || !balance.data) return <p role="alert" className="notice-error"><LocalizedText text={"Saldo belum dapat dimuat."} /></p>;
  const wallet = balance.data as OwnerBalance;
  const metadata = authUser?.user?.user_metadata || {};

  const prefill = getOwnerPayoutAccount(metadata);

  return (
    <div className="mx-auto max-w-6xl space-y-4 sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl"><LocalizedText text={"Tarik tunai"} /></h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-neutral-300"><LocalizedText text={"Ajukan pencairan dan lihat status pengajuan Anda."} /></p>
        </div>
        <Link href="/owner/profil" className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-bold text-[#255f74] hover:bg-slate-50 dark:border-neutral-800 dark:bg-neutral-900 dark:text-sky-200"><Building2 size={16} aria-hidden="true" />{" "}<LocalizedText text={"Kelola rekening"} /></Link>
      </header>
      <section aria-label="Ringkasan saldo" className="grid gap-2.5 xl:grid-cols-[minmax(15rem,1fr)_minmax(0,2fr)] xl:gap-3">
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-linear-to-br from-[#183c4d] to-[#286980] p-4 text-white shadow-sm sm:p-5">
          <div className="min-w-0"><p className="text-xs font-semibold text-sky-100 sm:text-sm"><LocalizedText text={"Saldo tersedia"} /></p><p className="mt-1 wrap-break-word text-2xl font-extrabold tracking-tight tabular-nums sm:text-3xl">{formatIDR(wallet.available)}</p></div>
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-white/15"><Wallet size={21} aria-hidden="true" /></span>
        </div>
        <OwnerBalanceStats wallet={wallet} />
      </section>
      {!live && <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2.5 text-sm text-sky-950 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200"><Info size={16} className="mt-0.5 shrink-0" aria-hidden="true" />{" "}<LocalizedText text={"Pencairan uji coba tidak memindahkan dana ke rekening."} /></p>}
      <OwnerPayoutClient
        availableBalance={wallet.available}
        initialRequests={history.data ?? []}
        historyUnavailable={Boolean(history.error)}
        prefill={prefill}
      />
    </div>
  );
}
