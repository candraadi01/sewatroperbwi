"use client";

import Image from "next/image";
import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { ArrowRight, CalendarDays, FolderOpen } from "lucide-react";
import type { ContentRow } from "@/lib/services/content";
import { useLanguage } from "@/lib/i18n/context";
import styles from "./cinematic.module.css";

export function ArticleCards({ articles }: { articles: ContentRow[] }) {
  const { t, language } = useLanguage();
  if (!articles.length) return <p className={styles.emptyContent}>{t("articles_empty", "Belum ada artikel yang dipublikasikan.")}</p>;
  return (
    <div className={styles.articleList}>
      {articles.map((article) => {
        const image = article.cover_image_url || "/images/landing/article-menjangan.jpg";
        return (
          <article key={article.id} className={styles.articleRow}>
            <Link href={`/artikel/${article.slug}`} aria-label={article.title} className={styles.articlePhoto}>
              <Image src={image} alt="" fill sizes="(max-width: 600px) 100vw, (max-width: 1000px) 40vw, 380px" className="object-cover"
                unoptimized={image.startsWith("https://") && !image.startsWith("https://res.cloudinary.com/")} />
            </Link>
            <div className={styles.articleBody}>

              <h3><Link href={`/artikel/${article.slug}`}><LocalizedText text={article.title} /></Link></h3>
              <div className={styles.articleMeta}>
                {article.published_at && <time dateTime={article.published_at}><CalendarDays size={15} aria-hidden="true" />{new Intl.DateTimeFormat(language, { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Jakarta" }).format(new Date(article.published_at))}</time>}
                {article.category_name && <Link href={`/artikel?kategori=${encodeURIComponent(article.category_name)}`}><FolderOpen size={15} aria-hidden="true" /><LocalizedText text={article.category_name} /></Link>}
              </div>
              {article.excerpt && <p className={styles.articleExcerpt}><LocalizedText text={article.excerpt} /></p>}
              <Link href={`/artikel/${article.slug}`} className={styles.articleRead}>{t("articles_read", "Baca artikel")} <ArrowRight size={14} /></Link>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function ArticleSection({ articles }: { articles: ContentRow[] }) {
  const { t } = useLanguage();
  return (
    <section className={`${styles.container} ${styles.section}`}>
      <div className={styles.articleSectionHeader}>
        <div><h2>{t("articles_title", "Artikel wisata")}</h2><p>{t("articles_subtitle", "Panduan singkat sebelum berangkat.")}</p></div>
      </div>
      <ArticleCards articles={articles.slice(0, 3)} />
      <div className={styles.sectionActions}>
        <Link href="/artikel" className={styles.secondary}>{t("articles_all", "Lihat semua artikel")} <ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
    </section>
  );
}
