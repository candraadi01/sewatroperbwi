import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { formatIDR } from "@/lib/utils/currency";
import { getMidtransCheckoutEnvironment, type PaymentEnvironment } from "@/lib/midtrans/mode";

type CheckoutReference = { snap_redirect_url: string | null };
type ReportEntry = {
  id: string;
  entry_type: "payment" | "refund";
  amount: number;
  created_at: string;
  attempt: CheckoutReference | null;
  refund: { attempt: CheckoutReference | null } | null;
};
const modeLabels: Record<PaymentEnvironment, string> = {
  production: "Pembayaran nyata",
  sandbox: "Pembayaran uji coba",
  unknown: "Mode belum terverifikasi",
};
export default async function Page() {
  await requireAdmin();
  const db = await createClient();
  const { data, error } = await db
    .from("payment_ledger")
    .select("id,entry_type,amount,created_at,attempt:payment_attempts(snap_redirect_url),refund:refunds(attempt:payment_attempts(snap_redirect_url))")
    .order("created_at", { ascending: false })
    .limit(500).overrideTypes<ReportEntry[], { merge: false }>();
  if (error)
    return (
      <p className="notice-error"><LocalizedText text={"Laporan belum dapat dimuat dari database."} /></p>
    );
  const totals = {
    production: { paid: 0, refund: 0 },
    sandbox: { paid: 0, refund: 0 },
    unknown: { paid: 0, refund: 0 },
  };
  const rows = (data ?? []).map(entry => {
    const mode = getMidtransCheckoutEnvironment(entry.attempt?.snap_redirect_url ?? entry.refund?.attempt?.snap_redirect_url);
    if (entry.entry_type === "payment") totals[mode].paid += entry.amount;
    else totals[mode].refund += Math.abs(entry.amount);
    return { ...entry, mode };
  });
  return (
    <div className="space-y-7">
      <header>
        <p className="eyebrow"><LocalizedText text={"Catatan keuangan"} /></p>
        <h1 className="heading-1 mt-3"><LocalizedText text={"Laporan pembayaran"} /></h1>
        <p className="mt-3 text-neutral-500">
          <LocalizedText text={"Ringkasan hingga 500 entri terbaru berdasarkan jenis pembayaran."} />
        </p>
      </header>
      <div className="grid sm:grid-cols-3 gap-4">
        {(Object.keys(totals) as PaymentEnvironment[]).map(mode => (
          <div className="admin-panel" key={mode}>
            <p className="text-sm text-neutral-500">{modeLabels[mode]}</p>
            <p className="text-2xl font-semibold mt-3">{formatIDR(totals[mode].paid - totals[mode].refund)}</p>
            <p className="mt-2 text-xs text-neutral-500">
              <LocalizedText text={"Masuk"} />{" "}{formatIDR(totals[mode].paid)} &middot; Pengembalian {formatIDR(totals[mode].refund)}
            </p>
          </div>
        ))}
      </div>
      <section className="admin-panel overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead>
            <tr>
              <th className="p-3"><LocalizedText text={"Waktu"} /></th>
              <th className="p-3"><LocalizedText text={"Jenis"} /></th>
              <th className="p-3"><LocalizedText text={"Mode"} /></th>
              <th className="p-3"><LocalizedText text={"Nominal"} /></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-neutral-200">
                <td className="p-3">
                  {new Date(r.created_at).toLocaleString("id-ID", {
                    timeZone: "Asia/Jakarta",
                  })}
                </td>
                <td className="p-3"><LocalizedText text={r.entry_type === "payment" ? "Pembayaran" : "Pengembalian"} /></td>
                <td className="p-3">{modeLabels[r.mode]}</td>
                <td className="p-3 whitespace-nowrap">{formatIDR(r.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="text-neutral-500 py-5">
            <LocalizedText text={"Belum ada pembayaran terverifikasi."} />
          </p>
        )}
      </section>
    </div>
  );
}
