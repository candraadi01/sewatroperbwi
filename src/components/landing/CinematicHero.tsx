"use client";

import Image from "next/image";
import { ArrowDown } from "lucide-react";
import { AvailabilitySearch } from "./AvailabilitySearch";
import { FleetShowcase } from "./FleetShowcase";
import type { FleetSlide } from "@/lib/hero-fleet";
import styles from "./cinematic.module.css";
import { useLanguage } from "@/lib/i18n/context";

import type { DestinationItem } from "@/lib/services/destinations";

export function CinematicHero({ destinations, passengerOptions, heading, accent, description, backdrop, eyebrow, fleet }: {
  destinations: DestinationItem[];
  passengerOptions: number[];
  heading: string;
  accent: string;
  description: string;
  backdrop: string;
  eyebrow: string;
  fleet: FleetSlide[];
}) {
  const { language, t } = useLanguage();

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
            <a href="#armada" className={styles.secondary}>
              {t("hero_action_fleet", "Lihat armada")} <ArrowDown size={17} aria-hidden="true" />
            </a>
          </div>
        </div>
        <FleetShowcase key={JSON.stringify(fleet)} slides={fleet} />
      </div>
      <div className={`${styles.container} ${styles.searchWrap}`} id="cari-trip">
        <AvailabilitySearch destinations={destinations} passengerOptions={passengerOptions} />
      </div>
    </section>
  );
}
