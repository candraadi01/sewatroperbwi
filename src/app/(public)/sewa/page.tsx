import { LocalizedText } from "@/lib/i18n/LocalizedText";
import styles from "@/components/landing/cinematic.module.css";
import Link from "next/link";
import { getProducts } from "@/lib/services/catalog";
import { getDestinations } from "@/lib/services/destinations";
import { getSearchCalendar, parseSearchPassengers } from "@/lib/services/availability-search";
import { getBookingDates } from "@/lib/utils/date";
import { getPassengerOptions } from "@/lib/services/search-options";
import { ProductCard, serviceLabels } from "@/components/ProductCard";
import { AvailabilitySearch } from "@/components/landing/AvailabilitySearch";
import { z } from "zod";

export default async function Catalog({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const { today, maxDate } = getBookingDates(0);
  const requestedDate = z.iso.date().safeParse(params.date);
  const date = requestedDate.success && requestedDate.data >= today && requestedDate.data <= maxDate
    ? requestedDate.data : "";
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
  const peserta = parseSearchPassengers(params.peserta);
  const service =
    typeof params.service === "string" && params.service in serviceLabels
      ? params.service
      : "";
  const sort =
    typeof params.sort === "string" &&
    ["price_asc", "price_desc", "duration_asc"].includes(params.sort)
      ? params.sort
      : "popular";

  const [matches, destinations, passengerOptions] = await Promise.all([getProducts({
    search: q,
    categorySlug: kategori,
    destination: destinasi,
    duration: durasi,
    serviceType: service,
    includeFleet: Boolean(date),
    sort: sort as "popular" | "price_asc" | "price_desc" | "duration_asc",
  }), getDestinations(), getPassengerOptions()]);
  const candidates = matches.filter((product) => (!date || !product.is_sample_data) &&
    (!peserta || product.passenger_capacity * (product.slug.startsWith("armada-") ? 1 : 10) >= peserta));

  const hasActiveFilter = Boolean(q || kategori || destinasi || durasi || peserta || service || (sort && sort !== "popular"));
  const isSearchFiltered = Boolean(date || hasActiveFilter);

  let unavailable = false;
  let products = candidates;
  const manualProducts = new Set<string>();
  let alternativeDates: string[] = [];
  if (date && candidates.length) {
    const nextDays = Array.from({ length: 4 }, (_, offset) =>
      new Date(Date.parse(date) + offset * 86400000).toISOString().slice(0, 10)
    ).filter((day) => day <= maxDate);
    try {
      const calendar = await getSearchCalendar(candidates.map(({ id }) => id), date, nextDays.at(-1) ?? date, peserta);
      const open = new Set(calendar.filter((entry) => entry.service_date === date).map((entry) => {
        if (entry.product_id && entry.needs_confirmation) manualProducts.add(entry.product_id);
        return entry.product_id;
      }));
      products = candidates.filter(({ id }) => open.has(id));
      if (!products.length) alternativeDates = nextDays.slice(1).filter((day) =>
        calendar.some((entry) => entry.service_date === day));
    } catch {
      unavailable = true;
      products = [];
    }
  }
  return (
    <div className={`${styles.landing} ${styles.publicPageBackdrop} min-h-screen py-6 md:py-16 font-sans`}>
      <div className="container-app">
        {/* Header Section */}
        <div className="max-w-3xl">
          <span className="inline-block px-3 py-1 bg-[var(--gold-wash)] text-[color:var(--gold)] rounded-full text-xs font-bold uppercase tracking-wider mb-2">
            <LocalizedText text={"Katalog Tour & Sewa Jeep"} />
          </span>
          <h1 className="text-2xl sm:text-3xl md:text-4xl font-black text-[color:var(--ink)] tracking-tight">
            <LocalizedText text={"Pilihan Paket Tour & Rental Jeep Trooper Banyuwangi"} />
          </h1>
          <p className="mt-3 text-[color:var(--mist)] text-xs sm:text-sm md:text-base leading-relaxed">
            <LocalizedText text={"Pilih paket sesuai rute, durasi, dan kapasitas perjalanan Anda."} />
          </p>

        </div>

        <div className={styles.catalogSearch}>
          <AvailabilitySearch
            key={JSON.stringify([destinasi, date, peserta])}
            destinations={destinations}
            passengerOptions={passengerOptions}
            initialDestination={destinasi}
            initialDate={date}
            initialPassengers={peserta ? String(peserta) : ""}
          />
        </div>
        {params.date && !date && <p role="alert" className="mt-3 text-sm"><LocalizedText text={"Pilih tanggal keberangkatan yang berlaku."} /></p>}

        {/* Filter Count & Reset */}
        <div className="my-6 flex flex-wrap justify-between items-center gap-3 text-xs text-[color:var(--mist)]">
          <div className="flex items-center gap-2 flex-wrap">
            {peserta > 0 && <span className="rounded-md bg-[var(--raised)] px-2 py-1">{peserta}{" "}<LocalizedText text={"peserta"} /></span>}
            <p className="font-semibold text-[color:var(--ink)]">
              <LocalizedText text={"Ditemukan"} />{" "}<span className="text-[color:var(--gold)] font-bold">{products.length}</span>{" "}<LocalizedText text={"pilihan paket tour Jeep"} />
            </p>
            {kategori && (
              <span className="px-2 py-0.5 bg-[var(--gold-wash)] text-[color:var(--gold)] rounded-md font-medium text-[11px]">
                <LocalizedText text={"Kategori:"} />{" "}{kategori}
              </span>
            )}
            {destinasi && (
              <span className="px-2 py-0.5 bg-[#15342b] text-emerald-300 rounded-md font-medium text-[11px]">
              <LocalizedText text={"Destinasi:"} />{" "}{destinations.find(({ queryParam }) => queryParam === destinasi)?.name ?? destinasi}
              </span>
            )}
            {durasi && (
              <span className="px-2 py-0.5 bg-[#3a2e19] text-amber-200 rounded-md font-medium text-[11px]">
                <LocalizedText text={"Durasi:"} />{" "}{durasi}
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
              <LocalizedText text={"✕ Tampilkan Semua Paket"} />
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
              <LocalizedText text={unavailable ? "Ketersediaan belum dapat diperiksa. Coba lagi sebentar." : date && candidates.length ? "Belum ada jadwal yang bisa diajukan pada tanggal ini." : "Belum ada paket yang sesuai dengan pencarian."} />
            </h2>
            <p className="mt-2 text-xs text-[color:var(--mist)]">
              <LocalizedText text={date && candidates.length ? "Coba pilihan tanggal lain." : "Coba ubah destinasi, jumlah peserta, atau filter lainnya."} />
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
              <LocalizedText text={"Lihat Semua Paket"} />
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
