import { ArrowDownToLine, Clock3, Send } from "lucide-react";
import { formatIDR } from "@/lib/utils/currency";

export type OwnerBalance = { pending: number; available: number; reserved: number; transferred: number; unreconciled: number };

const metrics = [
  { key: "pending", label: "Pendapatan tertunda", icon: Clock3, tone: "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200" },
  { key: "reserved", label: "Dalam pencairan", icon: Send, tone: "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200" },
  { key: "transferred", label: "Pencairan selesai", icon: ArrowDownToLine, tone: "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200" },
] as const;

export function OwnerBalanceStats({ wallet }: { wallet: OwnerBalance }) {
  return (
    <dl className="grid grid-cols-3 gap-1.5 sm:gap-3">
      {metrics.map(({ key, label, icon: Icon, tone }) => (
        <div key={key} className="min-w-0 rounded-xl border border-slate-200 bg-white p-2.5 shadow-xs sm:rounded-2xl sm:p-4 dark:border-neutral-800 dark:bg-neutral-900">
          <dt className="flex flex-col gap-2 text-[11px] leading-tight font-semibold text-slate-600 sm:flex-row sm:items-center sm:text-sm dark:text-neutral-300">
            <span className={`grid size-7 shrink-0 place-items-center rounded-lg sm:size-9 ${tone}`}><Icon size={15} aria-hidden="true" /></span>
            {label}
          </dt>
          <dd className="mt-2 wrap-break-word text-sm font-extrabold tabular-nums sm:text-xl">{formatIDR(wallet[key])}</dd>
        </div>
      ))}
    </dl>
  );
}
