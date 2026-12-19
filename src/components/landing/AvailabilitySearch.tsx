"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, MapPin, Search, Users } from "lucide-react";
import { interfacePhrase } from "@/lib/i18n/interface-phrases";
import { useLanguage } from "@/lib/i18n/context";
import type { DestinationItem } from "@/lib/services/destinations";
import { HeroDatePicker } from "./HeroDatePicker";
import styles from "./cinematic.module.css";

export function AvailabilitySearch({
  destinations,
  passengerOptions,
  initialDestination = "",
  initialDate = "",
  initialPassengers = "",
}: {
  destinations: DestinationItem[];
  passengerOptions: number[];
  initialDestination?: string;
  initialDate?: string;
  initialPassengers?: string;
}) {
  const router = useRouter();
  const { language, t } = useLanguage();
  const [destination, setDestination] = useState(initialDestination);
  const [date, setDate] = useState(initialDate);
  const [passengers, setPassengers] = useState(initialPassengers);
  const [searchError, setSearchError] = useState(false);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!date || !passengers) { setSearchError(true); return; }
    setSearchError(false);
    const params = new URLSearchParams();
    if (destination) params.set("destinasi", destination);
    if (date) params.set("date", date);
    params.set("peserta", passengers);

    router.push(`/sewa?${params.toString()}`);
  }

  return (
    <>
      <form className={styles.search} onSubmit={search} aria-label="Cari paket sewa Trooper">
        <div className={styles.searchField}>
          <MapPin size={20} aria-hidden="true" />
          <label>
            <span>{t("nav_destinations")}</span>
            <select value={destination} onChange={(event) => setDestination(event.target.value)}>
              <option value="">{t("search_all_destinations", "Semua destinasi")}</option>
              {initialDestination && !destinations.some(({ queryParam }) => queryParam === initialDestination) && (
                <option value={initialDestination}>{initialDestination}</option>
              )}
              {destinations.map(({ id, queryParam, name }) => <option value={queryParam} key={id}>{interfacePhrase(name,language) ?? name}</option>)}
            </select>
          </label>
        </div>
        <div className={styles.searchField}>
          <CalendarDays size={20} aria-hidden="true" />
          <div className={styles.dateField}>
            <span>{t("search_date_label", "Tanggal sewa")}</span>
            <HeroDatePicker value={date} onChange={setDate} schedules={[]} lookup={{ destination, passengers }} />
          </div>
        </div>
        <div className={styles.searchField}>
          <Users size={20} aria-hidden="true" />
          <label>
            <span>{interfacePhrase("Jumlah peserta", language) ?? "Jumlah peserta"}</span>
            <select value={passengers} onChange={(event) => setPassengers(event.target.value)}>
              <option value="">{t("search_select_count", "Pilih jumlah")}</option>
              {initialPassengers && !passengerOptions.includes(Number(initialPassengers)) &&
                <option value={initialPassengers}>{initialPassengers} {t("search_passenger_unit", "peserta")}</option>}
              {passengerOptions.map((count) =>
                <option value={count} key={count}>{count} {t("search_passenger_unit", "peserta")}</option>
              )}
            </select>
          </label>
        </div>
        <button type="submit" className={styles.primary}><Search size={18} aria-hidden="true" /> {interfacePhrase("Cek ketersediaan", language) ?? "Cek ketersediaan"}</button>
      </form>
      {searchError && <p role="alert" className="mt-2 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">{interfacePhrase("Pilih tanggal dan jumlah peserta.", language) ?? "Pilih tanggal dan jumlah peserta."}</p>}
    </>
  );
}
