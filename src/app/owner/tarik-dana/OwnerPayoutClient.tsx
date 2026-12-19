"use client";

import { LocalizedText, LocalizedInput, LocalizedOption } from "@/lib/i18n/LocalizedText";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ownerAccountNumberPattern, ownerBankNames } from "@/lib/owner-payout-account";
import { formatIDR } from "@/lib/utils/currency";
import {
  Wallet,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Building2,
  AlertCircle,
  Loader2,
  FileCheck,
  ReceiptText,
  XCircle,
} from "lucide-react";

export interface PayoutItem {
  id: string;
  amount: number;
  bank_name: string;
  account_number: string;
  account_holder: string;
  status: string;
  admin_notes?: string | null;
  transfer_proof_url?: string | null;
  requested_at: string;
  payment_environment: string | null;
}

export interface BankPrefill {
  bankName: string;
  accountNumber: string;
  accountHolder: string;
}

const MINIMUM = 100_000;
const field = "mt-1.5 min-h-11 w-full min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 text-sm font-medium outline-offset-2 dark:border-neutral-700 dark:bg-neutral-800";
const dateFormat = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
const statuses = {
  pending: { label: "Menunggu peninjauan", icon: Clock, tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  approved: { label: "Disetujui", icon: FileCheck, tone: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200" },
  transferred: { label: "Selesai", icon: CheckCircle2, tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
  rejected: { label: "Ditolak", icon: XCircle, tone: "bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200" },
};

export function OwnerPayoutClient({
  availableBalance,
  initialRequests,
  historyUnavailable,
  prefill,
}: {
  availableBalance: number;
  initialRequests: PayoutItem[];
  historyUnavailable: boolean;
  prefill: BankPrefill;
}) {
  const router = useRouter();
  const pending = useRef<{ input: string; key: string } | null>(null);
  const [submitted, setSubmitted] = useState<PayoutItem[]>([]);
  const [amount, setAmount] = useState<number>(availableBalance >= MINIMUM ? MINIMUM : 0);
  const [bankName, setBankName] = useState(prefill.bankName);
  const [accountNumber, setAccountNumber] = useState(prefill.accountNumber || "");
  const [accountHolder, setAccountHolder] = useState(prefill.accountHolder || "");

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const canWithdraw = availableBalance >= MINIMUM;
  const requests = [...submitted.filter((item) => !initialRequests.some((request) => request.id === item.id)), ...initialRequests];

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting || !canWithdraw) return;
    setIsSubmitting(true);
    setSuccessMessage("");
    setErrorMessage("");

    if (!Number.isInteger(amount) || amount < MINIMUM) {
      setErrorMessage("Nominal penarikan minimal Rp 100.000.");
      setIsSubmitting(false);
      return;
    }

    if (amount > availableBalance) {
      setErrorMessage(
        `Nominal melebihi saldo yang tersedia (${formatIDR(availableBalance)}).`,
      );
      setIsSubmitting(false);
      return;
    }

    try {
      const payload = { amount, bankName, accountNumber, accountHolder };
      const serialized = JSON.stringify(payload);
      if (pending.current?.input !== serialized) pending.current = { input: serialized, key: crypto.randomUUID() };
      const res = await fetch("/api/owner/payouts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, requestKey: pending.current.key }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal mengajukan penarikan dana.");
      }

      setSuccessMessage("Pengajuan terkirim dan menunggu peninjauan.");
      if (data.data) {
        setSubmitted((previous) => [data.data, ...previous.filter((item) => item.id !== data.data.id)]);
        setAmount(0);
        pending.current = null;
        router.refresh();
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Terjadi kesalahan pada sistem.",
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <section aria-labelledby="payout-form" className="min-w-0 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-5 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-3 dark:border-neutral-800">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e7f2f6] text-[#255f74] dark:bg-sky-950 dark:text-sky-200"><Wallet size={20} aria-hidden="true" /></span>
          <div><h2 id="payout-form" className="text-base font-extrabold"><LocalizedText text={"Ajukan pencairan"} /></h2><p className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Minimal"} />{" "}{formatIDR(MINIMUM)}</p></div>
        </div>

        {successMessage && (
          <div role="status" className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">
            <CheckCircle2 size={17} className="shrink-0" aria-hidden="true" />
            <span>{successMessage}</span>
          </div>
        )}

        {errorMessage && (
          <div role="alert" className="mt-3 flex items-center gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-200">
            <AlertCircle size={17} className="shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        )}

        {!canWithdraw && <p className="mt-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm text-slate-700 dark:bg-neutral-800 dark:text-neutral-200"><LocalizedText text={"Saldo belum mencapai nominal minimum."} /></p>}
        <form method="post" onSubmit={handleSubmit} className="mt-4 space-y-3">
          <fieldset disabled={!canWithdraw || isSubmitting} className="grid min-w-0 gap-3 disabled:opacity-65 sm:grid-cols-2">
          <div className="min-w-0 sm:col-span-2">
            <label htmlFor="payout-amount" className="block text-xs font-bold"><LocalizedText text={"Nominal penarikan (Rp)"} /></label>
            <LocalizedInput
              id="payout-amount"
              type="number"
              inputMode="numeric"
              min={MINIMUM}
              max={availableBalance}
              required
              value={amount || ""}
              onChange={(e) => setAmount(Number(e.target.value))}
              placeholder="Minimal Rp 100.000"
              className={field + " tabular-nums"}
            />
            {canWithdraw && <div role="group" aria-label="Pilih nominal cepat" className="mt-2 flex flex-wrap gap-1.5">
              {[25, 50, 100].map((percentage) => {
                const value = Math.floor(availableBalance * percentage / 100);
                return <button key={percentage} type="button" disabled={value < MINIMUM} onClick={() => setAmount(value)} aria-pressed={amount === value} className="min-h-11 rounded-lg border border-slate-200 px-3 text-xs font-bold hover:bg-sky-50 aria-pressed:border-[#327691] aria-pressed:bg-sky-50 disabled:opacity-45 dark:border-neutral-700 dark:hover:bg-neutral-800 dark:aria-pressed:bg-sky-950">{percentage === 100 ? "Semua saldo" : `${percentage}%`}</button>;
              })}
            </div>}
          </div>

          <label className="min-w-0 text-xs font-bold sm:col-span-2"><LocalizedText text={"Bank tujuan"} />
            <select
              required
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className={field}
            >
              <LocalizedOption value="" label={"Pilih bank"} />
              {!ownerBankNames.includes(prefill.bankName) && prefill.bankName && <option>{prefill.bankName}</option>}
              {ownerBankNames.map((bank) => <option key={bank}>{bank}</option>)}
            </select>
          </label>

          <label className="min-w-0 text-xs font-bold"><LocalizedText text={"Nomor rekening"} />
            <LocalizedInput
              type="text"
              inputMode="numeric"
              pattern={ownerAccountNumberPattern}
              minLength={4}
              maxLength={35}
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="Contoh: 1800123456"
              className={field}
            />
          </label>

          <label className="min-w-0 text-xs font-bold"><LocalizedText text={"Nama pemilik rekening"} />
            <LocalizedInput
              type="text"
              minLength={2}
              maxLength={100}
              required
              value={accountHolder}
              onChange={(e) => setAccountHolder(e.target.value)}
              placeholder="Sesuai rekening"
              className={field}
            />
          </label>
          </fieldset>

          <button
            type="submit"
            disabled={isSubmitting || !canWithdraw}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#256278] px-4 text-sm font-bold text-white hover:bg-[#1b4d60] disabled:opacity-50"
          >
            {isSubmitting ? (
              <>
                <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden="true" />
                <span><LocalizedText text={"Mengirim pengajuan"} /></span>
              </>
            ) : (
              <><ArrowUpRight size={16} aria-hidden="true" />{" "}<LocalizedText text={"Ajukan pencairan"} /></>
            )}
          </button>
        </form>
      </section>

      <section aria-labelledby="payout-history" className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center gap-3 border-b border-slate-100 px-3.5 py-3 sm:px-5 dark:border-neutral-800">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#e7f2f6] text-[#255f74] dark:bg-sky-950 dark:text-sky-200"><ReceiptText size={20} aria-hidden="true" /></span>
          <h2 id="payout-history" className="text-base font-extrabold"><LocalizedText text={"Riwayat pencairan"} /></h2>
        </div>
        {historyUnavailable && <p role="alert" className="p-4 text-sm text-rose-800 dark:text-rose-300"><LocalizedText text={"Riwayat pencairan belum dapat dimuat."} /></p>}
        {!historyUnavailable && !requests.length && <p className="p-5 text-sm text-slate-600 dark:text-neutral-300"><LocalizedText text={"Belum ada pengajuan pencairan."} /></p>}
        {!!requests.length && <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
          {requests.map((item) => {
            const legacy = item.payment_environment === null;
            const trial = item.payment_environment === "sandbox";
            const { label, icon: Icon, tone } = legacy ? { ...statuses.pending, label: "Perlu verifikasi" } : statuses[item.status as keyof typeof statuses] ?? statuses.pending;
            return <li key={item.id} className="space-y-2 px-3.5 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div><p className="text-base font-extrabold tabular-nums">{formatIDR(item.amount)}</p><time dateTime={item.requested_at} className="text-xs text-slate-600 dark:text-neutral-300">{dateFormat.format(new Date(item.requested_at))}</time></div>
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold ${tone}`}><Icon size={13} aria-hidden="true" /> {label}{trial && " · Uji coba"}</span>
              </div>
              <div className="flex items-start gap-2 text-xs text-slate-600 dark:text-neutral-300"><Building2 size={14} className="shrink-0" aria-hidden="true" /><p className="min-w-0 wrap-break-word"><strong>{item.bank_name}</strong> · •••• {item.account_number.slice(-4)}<br />{item.account_holder}</p></div>
              {!legacy && !trial && item.admin_notes && <p className="wrap-break-word rounded-lg bg-slate-50 p-2 text-xs text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">{item.admin_notes}</p>}
              {!legacy && !trial && item.transfer_proof_url && <a href={item.transfer_proof_url} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-bold text-[#255f74] hover:bg-slate-50 dark:border-neutral-700 dark:text-sky-200 dark:hover:bg-neutral-800"><LocalizedText text={"Bukti transfer"} />{" "}<ArrowUpRight size={13} aria-hidden="true" /></a>}
              {trial && item.status === "rejected" && item.admin_notes && <p className="wrap-break-word rounded-lg bg-slate-50 p-2 text-xs text-slate-700 dark:bg-neutral-800 dark:text-neutral-200">{item.admin_notes}</p>}
            </li>;
          })}
        </ul>}
      </section>
    </div>
  );
}
