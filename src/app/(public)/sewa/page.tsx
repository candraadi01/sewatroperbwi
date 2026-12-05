import { canSeeDemoFleet } from "@/lib/services/fleet-demo";
import styles from "@/components/landing/cinematic.module.css";
import Link from "next/link";
import { getProducts } from "@/lib/services/catalog";
import { getDestinations } from "@/lib/services/destinations";
import { getScheduleRange } from "@/lib/services/schedule";
import { ProductCard, serviceLabels } from "@/components/ProductCard";
import { AvailabilitySearch } from "@/components/landing/AvailabilitySearch";
import { createPublicClient } from "@/lib/supabase/public";
import { z } from "zod";

export default async function Catalog({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta" }).format(new Date());
  const requestedDate = z.iso.date().safeParse(params.date);
  const date = requestedDate.success && requestedDate.data >= today ? requestedDate.data : "";
  const kategori =
    typeof params.kategori === "string"
      ? params.kategori
      : typeof params.category === "string"
        ? params.category
        : "";
  const destinasi =
    typeof params.destinasi === "string"
      ? params.destinasi
      : typeof params.destination === "string"
        ? params.destination
        : "";
  const durasi =
    typeof params.durasi === "string"
      ? params.durasi
      : typeof params.duration === "string"
        ? params.duration
        : "";
  const peserta = typeof params.peserta === "string" && /^[1-8]$/.test(params.peserta)
    ? Number(params.peserta)
    : 0;
  const service =
    typeof params.service === "string" && params.service in serviceLabels
      ? params.service
      : "";
  const sort =
    typeof params.sort === "string" &&
    ["price_asc", "price_desc", "duration_asc"].includes(params.sort)
      ? params.sort
      : "popular";

  const [matches, destinations] = await Promise.all([getProducts({
    search: q,
    categorySlug: kategori,
    destination: destinasi,
    duration: durasi,
    serviceType: service,
    sort: sort as "popular" | "price_asc" | "price_desc" | "duration_asc",
  }), getDestinations()]);
  const isGroup = peserta >= 8;
  const candidates = peserta ? matches.filter((product) => product.passenger_capacity * (isGroup ? 10 : 1) >= peserta) : matches;

  const hasActiveFilter = Boolean(q || kategori || destinasi || durasi || peserta || service || (sort && sort !== "popular"));
  const isSearchFiltered = Boolean(date || hasActiveFilter);

  let unavailable = false;
  let products = candidates;
  const manualProducts = new Set<string>();
  let alternativeDates: string[] = [];
  if (date && candidates.length) {
    const db = createPublicClient();
    const includeFixture = await canSeeDemoFleet();
    const nextDays = Array.from({ length: 4 }, (_, offset) =>
      new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10)
    );
    const checks = await Promise.allSettled(candidates.map(async (product) => {
      if (product.is_sample_data) return null;
      const calendar = await getScheduleRange(date, nextDays[3], product.id);
      const time = product.default_start_time?.match(/^(?:[01][0-9]|2[0-3]):[0-5][0-9]/)?.[0] ?? "08:00";
      const unitsNeeded = isGroup ? Math.ceil(peserta / product.passenger_capacity) : 1;
      async function checkDay(day: string) {
        const schedule = calendar.find((item) => item.date === day);
        if (!schedule?.isAvailable) return null;
        if (schedule.needsConfirmation) return "manual";
        if (peserta <= 1) return "open";
        const { data, error } = await db.rpc("fleet_product_open_units", {
          p_product: product.id,
          p_date: day,
          p_start: time,
          p_passengers: Math.ceil(peserta / unitsNeeded),
          p_include_fixture: includeFixture,
        });
        if (error) throw new Error("Ketersediaan tidak dapat diperiksa");
        return Number(data) >= unitsNeeded ? "open" : null;
      }
      return { product, checkDay, status: await checkDay(date) };
    }));
    unavailable = checks.some((check) => check.status === "rejected");
    const checked = checks.flatMap((check) => check.status === "fulfilled" && check.value ? [check.value] : []);
    products = checked.flatMap(({ product, status }) => {
      if (status === "manual") manualProducts.add(product.id);
      return status ? [product] : [];
    });
    if (!products.length) {
      const alternatives = await Promise.all(nextDays.slice(1).map(async (day) => {
        const results = await Promise.allSettled(checked.map(({ checkDay }) => checkDay(day)));
        return results.some((result) => result.status === "fulfilled" && result.value) ? [day] : [];
      }));
      alternativeDates = alternatives.flat();
    }
  }
  return (
    <div className={`${styles.landing} ${styles.publicPageBackdrop} min-h-screen py-6 md:py-16 font-sans`}>
      <div className="container-app">
        {/* Header Section */}
        <div className="max-w-3xl">
          <span className="inline-block px-3 py-1 bg-[var(--gold-wash)] text-[color:var(--gold)] rounded-full text-xs font-bold uppercase tracking-wider mb-2">
            Katalog Tour & Sewa Jeep
          </span>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-[color:var(--ink)] tracking-tight">
            Pilihan Paket Tour & Rental Jeep Trooper Banyuwangi
          </h1>
          <p className="mt-3 text-[color:var(--mist)] text-xs sm:text-sm md:text-base leading-relaxed">
            Pilih paket sesuai rute, durasi, dan kapasitas perjalanan Anda.
          </p>

        </div>

        <div className={styles.catalogSearch}>
          <AvailabilitySearch
            key={JSON.stringify([destinasi, date, peserta])}
            destinations={destinations}
            initialDestination={destinasi}
            initialDate={date}
            initialPassengers={peserta ? String(peserta) : ""}
          />
        </div>
        {params.date && !date && <p role="alert" className="mt-3 text-sm">Pilih tanggal keberangkatan yang berlaku.</p>}

        {/* Filter Count & Reset */}
        <div className="my-6 flex flex-wrap justify-between items-center gap-3 text-xs text-[color:var(--mist)]">
          <div className="flex items-center gap-2 flex-wrap">
            {peserta > 0 && <span className="rounded-md bg-[var(--raised)] px-2 py-1">{isGroup ? `Rombongan · ${peserta} peserta` : `Kapasitas min. ${peserta} peserta / Jeep`}</span>}
            <p className="font-semibold text-[color:var(--ink)]">
              Ditemukan <span className="text-[color:var(--gold)] font-bold">{products.length}</span> pilihan paket tour Jeep
            </p>
            {kategori && (
              <span className="px-2 py-0.5 bg-[var(--gold-wash)] text-[color:var(--gold)] rounded-md font-medium text-[11px]">
                Kategori: {kategori}
              </span>
            )}
            {destinasi && (
              <span className="px-2 py-0.5 bg-[#15342b] text-emerald-300 rounded-md font-medium text-[11px]">
                Destinasi: {destinasi}
              </span>
            )}
            {durasi && (
              <span className="px-2 py-0.5 bg-[#3a2e19] text-amber-200 rounded-md font-medium text-[11px]">
                Durasi: {durasi}
              </span>
            )}
            {q && (
              <span className="px-2 py-0.5 bg-[var(--raised)] text-[color:var(--ink)] rounded-md font-medium text-[11px]">
                Kata Kunci: &ldquo;{q}&rdquo;
              </span>
            )}
          </div>
          {isSearchFiltered && (
            <Link href="/sewa" className="text-[color:var(--gold)] hover:underline font-bold flex items-center gap-1">
              ✕ Tampilkan Semua Paket
            </Link>
          )}
        </div>

        {/* Product Cards Grid */}
        {products.length ? (
          <div className={styles.contentGrid}>
            {products.map((p) => <ProductCard compact key={p.id} product={p} date={date} passengers={peserta} needsConfirmation={manualProducts.has(p.id)} />)}
          </div>
        ) : (
          <div className="bg-[var(--surface)] rounded-2xl p-12 text-center border border-[var(--line)]">
            <h2 className="text-lg font-bold text-[color:var(--ink)]">
              {unavailable ? "Ketersediaan sebagian paket belum dapat diperiksa." : date && candidates.length ? "Belum ada jadwal yang bisa diajukan pada tanggal ini." : "Belum ada paket yang sesuai dengan pencarian."}
            </h2>
            <p className="mt-2 text-xs text-[color:var(--mist)]">
              {date && candidates.length ? "Coba pilihan tanggal lain." : "Coba ubah destinasi, jumlah peserta, atau filter lainnya."}
            </p>
            {alternativeDates.length > 0 && <div className="mt-4 flex flex-wrap justify-center gap-2">
              {alternativeDates.map((day) => {
                const next = new URLSearchParams();
                Object.entries(params).forEach(([key, value]) => { if (typeof value === "string") next.set(key, value); });
                next.set("date", day);
                return <Link key={day} className="rounded-lg border px-3 py-2 text-sm" href={"/sewa?" + next.toString()}>
                  {new Date(day + "T00:00:00Z").toLocaleDateString("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" })}
                </Link>;
              })}
            </div>}
            <Link
              href="/sewa"
              className="mt-4 inline-block px-4 py-2 bg-[var(--gold)] text-[color:var(--on-gold)] text-xs font-bold rounded-xl hover:bg-[var(--gold-hover)] transition"
            >
              Lihat Semua Paket
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
