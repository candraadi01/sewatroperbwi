"use client";

import { useState, type FormEvent } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, MapPin, Search, Users } from "lucide-react";
import { HeroDatePicker } from "./HeroDatePicker";
import { FleetShowcase, type FleetSlide } from "./FleetShowcase";
import styles from "./cinematic.module.css";
import { useLanguage } from "@/lib/i18n/context";

import type { DestinationItem } from "@/lib/services/destinations";

export function CinematicHero({ destinations, heading, accent, description, backdrop, eyebrow, fleet }: {
  destinations: DestinationItem[];
  heading: string;
  accent: string;
  description: string;
  backdrop: string;
  eyebrow: string;
  fleet: FleetSlide[];
}) {
  const router = useRouter();
  const { language, t } = useLanguage();
  const [destination, setDestination] = useState("");
  const [date, setDate] = useState("");
  const [passengers, setPassengers] = useState("");
  const [searchError, setSearchError] = useState(false);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!date || !passengers) { setSearchError(true); return; }
    setSearchError(false);
    const params = new URLSearchParams();
    if (destination) params.set("destinasi", destination);
    if (date) params.set("date", date);
    if (passengers) params.set("peserta", passengers);
    const query = params.toString();
    router.push(query ? `/sewa?${query}` : "/sewa");
  }

  return (
    <section className={styles.hero} aria-labelledby="landing-title">
      <div className={styles.scenery} aria-hidden="true">
        <Image src={backdrop} alt="" fill sizes="100vw"
          preload className={styles.sceneryImage} />
      </div>
      <div className={`${styles.container} ${styles.heroGrid}`}>
        <div className={styles.heroCopy}>
          <p className={styles.eyebrow}>{language === "id" ? eyebrow : t("hero_eyebrow", eyebrow)}</p>
          <h1 id="landing-title">
            {language === "id" ? heading : t("hero_heading", heading)}{" "}
            {accent && <em>{language === "id" ? accent : t("hero_accent", accent)}</em>}
          </h1>
          <p className={styles.heroDescription}>
            {language === "id" ? description : t("hero_description", description)}
          </p>
          <div className={styles.heroActions}>
            <Link href="/armada" className={styles.secondary}>
              {t("hero_action_fleet", "Lihat armada")} <ArrowRight size={17} />
            </Link>
          </div>
        </div>
        <FleetShowcase key={fleet.map(({ name, photo }) => name + photo).join("|")} slides={fleet} />
      </div>
      <div className={`${styles.container} ${styles.searchWrap}`} id="cari-trip">
        <form className={styles.search} onSubmit={search} aria-label="Cari paket sewa Trooper">
          <div className={styles.searchField}>
            <MapPin size={20} aria-hidden="true" />
            <label>
              <span>{t("nav_destinations")}</span>
              <select value={destination} onChange={(event) => setDestination(event.target.value)}>
                <option value="">{t("search_all_destinations", "Semua destinasi")}</option>
                {destinations.map(({ id, queryParam, name }) => <option value={queryParam} key={id}>{name}</option>)}
              </select>
            </label>
          </div>
          <div className={styles.searchField}>
            <CalendarDays size={20} aria-hidden="true" />
            <div className={styles.dateField}>
              <span>{t("search_date_label", "Tanggal sewa")}</span>
              <HeroDatePicker value={date} onChange={setDate} schedules={[]} />
            </div>
          </div>
          <div className={styles.searchField}>
            <Users size={20} aria-hidden="true" />
            <label>
              <span>{t("search_passengers_label", "Peserta per Jeep")}</span>
              <select value={passengers} onChange={(event) => setPassengers(event.target.value)}>
                <option value="">{t("search_select_count", "Pilih jumlah")}</option>
                {Array.from({ length: 7 }, (_, index) => index + 1).map((count) =>
                  <option value={count} key={count}>{count} {t("search_passenger_unit", "peserta")}</option>
                )}
              </select>
            </label>
          </div>
          <button type="submit" className={styles.primary}><Search size={18} /> {language === "id" ? "Cek ketersediaan" : t("search_submit", "Cari trip")}</button>
        </form>
        {searchError && <p role="alert" className="mt-2 rounded-xl bg-amber-100 p-3 text-sm text-amber-950">{language === "id" ? "Pilih tanggal dan jumlah peserta." : "Select a date and party size."}</p>}
      </div>
    </section>
  );
}
