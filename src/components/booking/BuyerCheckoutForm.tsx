"use client";

import { LocalizedText, LocalizedInput } from "@/lib/i18n/LocalizedText";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { getFleetColorDisplay, readFleetColors } from "@/lib/fleet-color-options";
import { clearCheckoutQuote, loadCheckoutQuote, saveCheckoutQuote, type CheckoutQuote } from "@/lib/booking/checkout-draft";
import { formatIDR } from "@/lib/utils/currency";
import type { AuthUser } from "@/lib/auth/helpers";
import {
  ArrowLeft,
  ShieldCheck,
  Calendar,
  Car,
  MapPin,
  User,
  MessageCircle,
  AlertCircle,
  ArrowRight,
} from "lucide-react";

interface DraftFields {
  name?: string;
  phone?: string;
  email?: string;
  pickupAddress?: string;
  notes?: string;
}

function formatIndonesianDate(dateStr: string) {
  try {
    const d = new Date(dateStr + "T00:00:00");
    return d.toLocaleDateString("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric",
    });
  } catch {
    return dateStr;
  }
}

const input = "mt-1.5 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-base text-slate-900 placeholder:text-slate-500 focus:border-[#327691] focus:outline-2 focus:outline-offset-1 focus:outline-[#327691] sm:text-sm";
const card = "min-w-0 rounded-2xl border border-slate-200 bg-white shadow-xs";

export function BuyerCheckoutForm({ quoteId, user, contact, terms }: {
  quoteId: string;
  user: Pick<AuthUser, "id" | "email" | "fullName" | "phone">;
  contact: string | null;
  terms: { version: number; text: string };
}) {
  const router = useRouter();
  const [quote, setQuote] = useState<CheckoutQuote | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<DraftFields>({});
  const key = useRef("");
  const [termsOpen, setTermsOpen] = useState(false);

  const draftKey = quote ? `checkout-draft:${user.id}:${quote.quote_id}` : "";

  function persistDraft(fields: DraftFields) {
    if (!draftKey) return;
    try { sessionStorage.setItem(draftKey, JSON.stringify(fields)); } catch { /* Storage is optional. */ }
  }

  function updateDraft(field: keyof DraftFields, value: string) {
    const nextDraft = { ...draft, [field]: value };
    setDraft(nextDraft);
    persistDraft(nextDraft);
  }

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const saved = loadCheckoutQuote({ quoteId });
      if (saved) {
        let savedDraft: DraftFields | null = null;
        try {
          const storageKey = `checkout-draft:${user.id}:${saved.quote_id}`;
          savedDraft = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
        } catch { /* Profile and quote fields still work without the draft. */ }
        setQuote({ ...saved, preferredColor: readFleetColors([saved.preferredColor])[0] });
        setDraft({
          name: savedDraft?.name ?? user.fullName,
          email: savedDraft?.email ?? user.email,
          phone: savedDraft?.phone ?? user.phone,
          pickupAddress: savedDraft?.pickupAddress ?? saved.pickup_address ?? saved.pickup_zone?.name,
          notes: savedDraft?.notes,
        });
      }
      setReady(true);
    });
    return () => {
      active = false;
    };
  }, [quoteId, user.id, user.email, user.fullName, user.phone]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!quote?.pickup_zone || busy) return;
    const form = e.currentTarget;
    const fields = new FormData(form);
    setBusy(true);
    setError("");

    const formDataPayload = {
      productId: quote.product_id,
      serviceDate: quote.service_date,
      startTime: quote.start_time,
      numUnits: quote.num_units,
      numPassengers: quote.num_passengers,
      pickupZoneId: quote.pickup_zone.id,
      pickupAddress: String(fields.get("pickupAddress") || ""),
      promoCode: quote.promo_code || "",
      contactName: String(fields.get("name")),
      contactPhone: String(fields.get("phone")),
      contactEmail: String(fields.get("email")),
      paymentChoice: quote.dp_amount > 0 && quote.dp_amount < quote.total_amount ? "dp" : "full",
      preferredColor: quote.preferredColor,
      termsAccepted: fields.get("terms") === "on",
      termsVersion: terms.version,
      notes: String(fields.get("notes") || ""),
      idempotencyKey: "",
      expectedTotal: quote.total_amount,
    };

    try {
      const intent = "booking-intent:" + quote.quote_id;
      if (!key.current) {
        try { key.current = sessionStorage.getItem(intent) ?? ""; } catch { /* Storage is optional. */ }
        key.current ||= crypto.randomUUID();
        try { sessionStorage.setItem(intent, key.current); } catch { /* Keep the key for retries in this form. */ }
      }
      formDataPayload.idempotencyKey = key.current;

      const r = await fetch("/api/checkout/create-booking", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(formDataPayload),
      });
      const data = await r.json();

      if (r.status === 401) {
        persistDraft({
          name: formDataPayload.contactName,
          phone: formDataPayload.contactPhone,
          email: formDataPayload.contactEmail,
          pickupAddress: formDataPayload.pickupAddress,
          notes: formDataPayload.notes,
        });
        saveCheckoutQuote(quote);

        const returnPath = window.location.pathname + window.location.search;
        router.push(`/auth/login?redirectTo=${encodeURIComponent(returnPath)}`);
        return;
      }

      if (r.status === 409 && data.code === "terms_changed") {
        const consent = form.elements.namedItem("terms");
        if (consent instanceof HTMLInputElement) consent.checked = false;
        setTermsOpen(true);
        router.refresh();
      }
      if (!r.ok) throw new Error(data.error || "Pesanan belum dapat diproses.");

      clearCheckoutQuote(quote.quote_id);
      try {
        sessionStorage.removeItem(draftKey);
        sessionStorage.removeItem(intent);
      } catch { /* Booking has already been submitted. */ }

      router.replace("/buyer/pesanan?submitted=" + encodeURIComponent(data.data.bookingId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Jaringan bermasalah.");
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <div className="container-app py-20 flex flex-col items-center justify-center text-center">
        <div className="w-10 h-10 border-3 border-[#327691] border-t-transparent rounded-full animate-spin mb-4" />
        <p className="text-sm font-semibold text-slate-600"><LocalizedText text={"Memuat formulir pengajuan sewa…"} /></p>
      </div>
    );
  }

  if (!quote?.pickup_zone) {
    return (
      <div className="container-app py-16 max-w-xl mx-auto text-center">
        <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto mb-4">
          <AlertCircle size={32} />
        </div>
        <h1 className="text-2xl font-black text-slate-900"><LocalizedText text={quote ? "Pilih area penjemputan" : "Pilih paket wisata"} /></h1>
        <p className="mt-2 text-sm text-slate-600 leading-relaxed">
          <LocalizedText text={quote ? "Kembali ke detail paket untuk memilih area jemput sebelum melanjutkan." : "Pilih paket dari katalog untuk memulai booking."} />
        </p>
        <div className="mt-6 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            href={quote?.product_slug ? "/sewa/" + encodeURIComponent(quote.product_slug) : "/sewa"}
            className="w-full sm:w-auto px-6 py-3 rounded-xl bg-[#327691] hover:bg-[#263b46] text-white text-sm font-bold shadow-md transition"
          >
            <LocalizedText text={quote?.product_slug ? "Kembali ke paket" : "Buka katalog"} /> →
          </Link>
          <Link
            href="/buyer/pesanan"
            className="w-full sm:w-auto px-6 py-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-bold transition"
          >
            <LocalizedText text={"Lihat Pesanan Saya"} />
          </Link>
        </div>
      </div>
    );
  }


  const date = formatIndonesianDate(quote.service_date);
  const planUrl = quote.product_slug
    ? "/sewa/" + encodeURIComponent(quote.product_slug) + "?date=" + encodeURIComponent(quote.service_date) +
      "&peserta=" + quote.num_passengers + "#booking-card"
    : "/sewa";
  const hasDp = quote.dp_amount > 0 && quote.dp_amount < quote.total_amount;

  return (
    <div className="mx-auto max-w-6xl space-y-5 pb-5 sm:space-y-6">
      <header>
        <Link href="/sewa" className="mb-2 inline-flex min-h-11 items-center gap-2 text-sm font-bold text-[#255b70] hover:underline">
          <ArrowLeft size={16} aria-hidden="true" />{" "}<LocalizedText text={"Kembali ke katalog"} />
        </Link>
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-3xl"><LocalizedText text={"Ajukan booking"} /></h1>
        <p className="mt-1 text-sm text-slate-600"><LocalizedText text={"Periksa rincian trip dan lengkapi kontak pemesan."} /></p>
      </header>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:gap-6">
        <aside aria-labelledby="checkout-summary" className={card + " overflow-hidden xl:sticky xl:top-24 xl:col-start-2"}>
          <div className="border-b border-[#dbe9ed] bg-[#eaf4f6] p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-x-3">
              <h2 id="checkout-summary" className="text-sm font-semibold text-[#255b70]"><LocalizedText text={"Ringkasan trip"} /></h2>
              <Link href={planUrl} className="inline-flex min-h-9 items-center text-sm font-bold text-[#255b70] underline-offset-4 hover:underline"><LocalizedText text={"Ubah trip"} /></Link>
            </div>
            <p className="mt-0.5 break-words text-lg font-extrabold leading-snug text-slate-900"><LocalizedText text={quote.product_name} /></p>
          </div>
          <div className="space-y-4 p-4 sm:p-5">
            <ul className="space-y-2.5 text-sm text-slate-700">
              <li className="flex items-start gap-2.5">
                <Calendar size={16} className="mt-0.5 shrink-0 text-[#327691]" aria-hidden="true" />
                <span>{date}{quote.start_time && " · " + quote.start_time.slice(0, 5) + " WIB"}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <Car size={16} className="mt-0.5 shrink-0 text-[#327691]" aria-hidden="true" />
                <span>{quote.num_units}{" "}<LocalizedText text={"Jeep ·"} />{" "}{quote.num_passengers}{" "}<LocalizedText text={"peserta"} />
                  {quote.preferredColor && <span className="block text-slate-600"><LocalizedText text={"Pilihan warna"} />{" "}{getFleetColorDisplay(quote.preferredColor).label}</span>}
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <MapPin size={16} className="mt-0.5 shrink-0 text-[#327691]" aria-hidden="true" />
                <span className="min-w-0 break-words">{quote.pickup_zone.name}</span>
              </li>
            </ul>

            <dl className="space-y-2 border-t border-slate-200 pt-4 text-sm tabular-nums">
              {quote.breakdown.map((item, index) => (
                <div key={index} className="flex items-baseline justify-between gap-3 text-slate-600">
                  <dt className="min-w-0 break-words">{item.label}</dt>
                  <dd className="shrink-0 text-right font-semibold text-slate-800">{formatIDR(item.amount)}</dd>
                </div>
              ))}
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-slate-200 pt-3">
                <dt className="font-bold text-slate-800"><LocalizedText text={"Total biaya"} /></dt>
                <dd className="text-xl font-extrabold text-[#254a59]">{formatIDR(quote.total_amount)}</dd>
              </div>
              {hasDp && <div className="flex flex-wrap justify-between gap-x-3 text-slate-700">
                <dt><LocalizedText text={"DP setelah disetujui"} /></dt>
                <dd className="font-bold">{formatIDR(quote.dp_amount)}</dd>
              </div>}
            </dl>
            <p className="flex items-start gap-2 rounded-xl bg-slate-100 p-3 text-sm leading-relaxed text-slate-700">
              <ShieldCheck size={17} className="mt-0.5 shrink-0 text-[#255b70]" aria-hidden="true" />
              <LocalizedText text={"Pembayaran dibuka setelah pengajuan disetujui."} />
            </p>
          </div>
        </aside>

        <form method="post" onSubmit={submit} className={card + " xl:col-start-1 xl:row-start-1"}>
          <section aria-labelledby="checkout-contact" className="space-y-4 p-4 sm:p-6">
            <h2 id="checkout-contact" className="flex items-center gap-2 text-base font-extrabold text-slate-900 sm:text-lg">
              <User size={18} className="text-[#327691]" aria-hidden="true" />{" "}<LocalizedText text={"Kontak pemesan"} />
            </h2>
            <label className="block text-sm font-semibold text-slate-800">
              <LocalizedText text={"Nama lengkap"} />
              <input name="name" className={input} required minLength={2} maxLength={100} autoComplete="name"
                value={draft.name ?? ""} onChange={(e) => updateDraft("name", e.target.value)} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="min-w-0 text-sm font-semibold text-slate-800">
                <LocalizedText text={"Nomor WhatsApp"} />
                <LocalizedInput name="phone" className={input} type="tel" required maxLength={18} autoComplete="tel"
                  placeholder="08xxxxxxxxxx" value={draft.phone ?? ""} onChange={(e) => updateDraft("phone", e.target.value)} />
              </label>
              <label className="min-w-0 text-sm font-semibold text-slate-800">
                <LocalizedText text={"Email"} />
                <input name="email" className={input} type="email" required maxLength={255} autoComplete="email"
                  value={draft.email ?? ""} onChange={(e) => updateDraft("email", e.target.value)} />
              </label>
            </div>
          </section>

          <section aria-labelledby="checkout-pickup" className="space-y-4 border-t border-slate-200 p-4 sm:p-6">
            <h2 id="checkout-pickup" className="flex items-center gap-2 text-base font-extrabold text-slate-900 sm:text-lg">
              <MapPin size={18} className="text-[#327691]" aria-hidden="true" />{" "}<LocalizedText text={"Penjemputan"} />
            </h2>
            <label className="block text-sm font-semibold text-slate-800">
              <LocalizedText text={"Titik jemput"} />
              <LocalizedInput name="pickupAddress" className={input} aria-describedby="checkout-pickup-hint" maxLength={500}
                placeholder="Nama hotel, stasiun, atau alamat" value={draft.pickupAddress ?? ""}
                onChange={(e) => updateDraft("pickupAddress", e.target.value)} />
            </label>
            <p id="checkout-pickup-hint" className="-mt-2 text-sm text-slate-600"><LocalizedText text={"Tulis titik temu di area"} />{" "}{quote.pickup_zone.name}.</p>
            <label className="block text-sm font-semibold text-slate-800">
              <LocalizedText text={"Catatan"} />{" "}<span className="font-normal text-slate-600"><LocalizedText text={"(opsional)"} /></span>
              <textarea name="notes" className={input} maxLength={1000} rows={2} value={draft.notes ?? ""}
                onChange={(e) => updateDraft("notes", e.target.value)} />
            </label>
          </section>

          <section aria-label="Persetujuan dan pengiriman" className="space-y-2.5 rounded-b-2xl border-t border-slate-200 bg-slate-50 px-4 py-3 sm:px-6 sm:py-4">
            <div className="flex min-h-10 items-center gap-2.5 text-sm leading-relaxed text-slate-800">
              <input key={terms.version} id="checkout-terms" name="terms" type="checkbox" required
                aria-label="Saya menyetujui Syarat dan Ketentuan sewa" className="size-4 shrink-0 accent-[#255b70]" />
              <p>
                <label htmlFor="checkout-terms" className="cursor-pointer"><LocalizedText text={"Saya menyetujui"} /></label>{" "}
                <button type="button" aria-expanded={termsOpen} aria-controls="checkout-terms-content"
                  onClick={() => setTermsOpen(!termsOpen)} className="font-bold text-[#255b70] underline underline-offset-2">
                  Syarat &amp; Ketentuan sewa
                </button>.
              </p>
            </div>
            <div id="checkout-terms-content" hidden={!termsOpen} className="rounded-lg border border-slate-200 bg-white px-3.5 py-3 text-sm leading-relaxed text-slate-700">
              <p className="whitespace-pre-wrap break-words">{terms.text.trim() || "Ketentuan sewa sedang disiapkan pengelola."}</p>
              <Link href="/kebijakan-pembatalan" target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center py-1 font-semibold text-[#255b70] underline">
                <LocalizedText text={"Kebijakan pembatalan (tab baru)"} />
              </Link>
            </div>
            {error && <p role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />{error}
            </p>}
            {quote.is_sample_pricing && <p className="text-sm text-slate-700"><LocalizedText text={"Pengajuan belum tersedia sampai tarif paket ditetapkan."} /></p>}
            <button type="submit" disabled={busy || quote.is_sample_pricing}
              className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#2c6881] px-4 py-2 text-sm font-extrabold text-white hover:bg-[#255b70] disabled:opacity-55">
              <LocalizedText text={busy ? "Mengirim pengajuan…" : "Kirim pengajuan"} />
              {!busy && <ArrowRight size={18} aria-hidden="true" />}
            </button>
            {contact && <a href={contact} target="_blank" rel="noopener noreferrer"
              className="flex min-h-10 items-center justify-center gap-2 text-sm font-semibold text-[#255b70] hover:underline">
              <MessageCircle size={16} aria-hidden="true" />{" "}<LocalizedText text={"Tanya lewat WhatsApp"} />
            </a>}
          </section>
        </form>
      </div>
    </div>
  );
}
