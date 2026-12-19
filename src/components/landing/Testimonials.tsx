"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { ArrowRight, Quote, Star } from "lucide-react";
import { useLanguage } from "@/lib/i18n/context";
import type { TestimonialItem } from "@/lib/services/testimonials";
import styles from "./cinematic.module.css";
import { useCardReveal } from "./useCardReveal";

export function ReviewCards({ items, featured = false }: { items: TestimonialItem[]; featured?: boolean }) {
  const list = useCardReveal<HTMLDivElement>(featured && items.length > 0);
  if (!items.length) return <p className={styles.emptyContent}><LocalizedText text={"Belum ada ulasan yang dipublikasikan."} /></p>;

  return (
    <div ref={list} className={`${styles.reviewGrid}${featured ? " " + styles.featuredReviews : ""}`}>
      {items.map((review) => {
        const stars = Math.min(5, Math.max(0, review.stars));
        return (
          <article key={review.id} className={styles.reviewCard} onPointerDown={(event) => {
            if (featured || event.pointerType !== "touch" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
            event.currentTarget.animate(
              [{ scale: 1 }, { scale: 1.025, offset: 0.45 }, { scale: 1 }],
              { duration: 360, easing: "ease-out" },
            );
          }}>
            <header>
              <span className={styles.reviewAvatar} aria-hidden="true">{review.name.trim().slice(0, 1).toUpperCase()}</span>
              <div><h3>{review.name}</h3><p>{review.city}</p></div>
            </header>
            <div className={styles.reviewStars} aria-label={`${stars} dari 5 bintang`}>
              {Array.from({ length: stars }, (_, index) => <Star key={index} size={14} fill="currentColor" aria-hidden="true" />)}
            </div>
            {featured && <Quote className={styles.reviewQuote} aria-hidden="true" size={24} />}
            <blockquote>{review.content}</blockquote>
          </article>
        );
      })}
    </div>
  );
}

export function Testimonials({ items }: { items: TestimonialItem[] }) {
  const { t } = useLanguage();
  return (
    <section id="testimonial" aria-labelledby="home-reviews-heading" className={`${styles.container} ${styles.section}`}>
      <div className={styles.sectionHeader}>
        <div><h2 id="home-reviews-heading">{t("testimonials_title", "Ulasan pelanggan")}</h2><p>{t("testimonials_subtitle", "Pengalaman wisatawan saat menjelajahi Banyuwangi bersama kami.")}</p></div>
      </div>
      <ReviewCards items={items.slice(0, 3)} featured />
      <div className={`${styles.sectionActions} ${styles.reviewAction}`}>
        <Link className={styles.secondary} href="/testimonial">{t("testimonials_all", "Lihat semua ulasan")} <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
