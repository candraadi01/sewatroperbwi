"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useState, useRef } from "react";
import { CreditCard, Loader2, AlertCircle } from "lucide-react";
import { formatIDR } from "@/lib/utils/currency";

export function PaymentButton({
  code,
  label,
  sandbox = false,
  totalAmount,
  dpAmount,
  lockedPayment,
  defaultChoice = "dp",
  balanceDeadlineLabel,
}: {
  code: string;
  label?: string;
  sandbox?: boolean;
  totalAmount?: number;
  dpAmount?: number;
  lockedPayment?: { choice: "dp" | "full"; amount: number };
  defaultChoice?: "dp" | "full";
  balanceDeadlineLabel?: string;
}) {
  const [selection, setChoice] = useState<"dp" | "full">(defaultChoice);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const key = useRef("");

  const effectiveDp = dpAmount ?? 0;
  const effectiveTotal = totalAmount ?? 0;
  const canChoose = !lockedPayment && effectiveDp > 0 && effectiveDp < effectiveTotal;
  const choice = lockedPayment?.choice ?? (canChoose ? selection : "full");
  const currentPayAmount = lockedPayment?.amount ?? (choice === "dp" ? effectiveDp : effectiveTotal);

  async function openPayment() {
    if (busy) return;
    setBusy(true);
    setError("");

    try {
      key.current ||= crypto.randomUUID();
      const res = await fetch("/api/payments/" + encodeURIComponent(code), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey: key.current,
          paymentChoice: choice,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal memproses pembayaran.");
      }

      // Jika Midtrans sungguhan sudah terkonfigurasi dan ada redirectUrl
      if (data.redirectUrl) {
        const url = new URL(data.redirectUrl);
        if (
          url.protocol !== "https:" ||
          !["app.midtrans.com", "app.sandbox.midtrans.com"].includes(url.hostname)
        ) {
          throw new Error("Tautan gateway pembayaran tidak valid.");
        }
        window.location.assign(url.href);
        return;
      }

      throw new Error("Respon gateway tidak dikenali.");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Pembayaran belum dapat dibuka.",
      );
      setBusy(false);
    }
  }

  return (
    <>
      <div className="w-full space-y-3.5">
        {sandbox && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700"><LocalizedText text={"Gunakan metode pembayaran uji coba. Tidak ada dana yang ditagihkan."} /></p>}
        {canChoose && (
          <fieldset className="grid grid-cols-2 gap-2">
            <legend className="mb-2 text-sm font-semibold"><LocalizedText text={"Metode pembayaran"} /></legend>
            {[
              { value: "dp" as const, title: "Uang muka (DP)", amount: effectiveDp },
              { value: "full" as const, title: "Bayar lunas", amount: effectiveTotal },
            ].map((option) => (
              <label key={option.value} className={`flex min-w-0 cursor-pointer items-start gap-2 rounded-xl border p-2.5 focus-within:ring-2 focus-within:ring-[#327691] sm:p-3 ${choice === option.value ? "border-[#327691] bg-[#edf6f9]" : "border-slate-200 bg-white"}`}>
                <input className="mt-0.5 shrink-0 accent-[#327691]" type="radio" name="payment-choice" checked={choice === option.value} onChange={() => setChoice(option.value)} disabled={busy} />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold text-slate-700">{option.title}</span>
                  <strong className="block break-words text-sm tabular-nums text-slate-900">{formatIDR(option.amount)}</strong>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {effectiveTotal > currentPayAmount && choice === "dp" && (
          <p className="rounded-xl bg-[#edf6f9] px-3 py-2.5 text-xs leading-relaxed text-[#255b70]">
            <LocalizedText text={"Setelah DP terverifikasi, sisa"} />{" "}{formatIDR(effectiveTotal - currentPayAmount)}{" "}<LocalizedText text={"dapat dilunasi melalui halaman pesanan."} />
            {balanceDeadlineLabel && <>{" "}<LocalizedText text={"Pelunasan paling lambat"} />{" "}<strong>{balanceDeadlineLabel}</strong>.</>}
          </p>
        )}

        <button
          onClick={openPayment}
          disabled={busy}
          className="w-full py-3.5 px-6 rounded-xl bg-[#327691] hover:bg-[#263b46] active:scale-[0.99] text-white text-xs sm:text-sm font-black shadow-md hover:shadow-lg transition cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 min-h-[46px]"
        >
          {busy ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-white" />
              <span><LocalizedText text={"Menyiapkan pembayaran..."} /></span>
            </>
          ) : (
            <>
              <CreditCard className="w-4 h-4 text-emerald-300" />
              <span>
                {label || `${choice === "dp" ? "Bayar DP" : "Bayar lunas"} ${formatIDR(currentPayAmount)}`}
              </span>
            </>
          )}
        </button>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs flex items-start gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

    </>
  );
}
