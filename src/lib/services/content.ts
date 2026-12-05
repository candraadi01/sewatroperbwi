import { cache } from "react";
import { createPublicClient } from "@/lib/supabase/public";
import { isSupabaseConfigured } from "@/lib/supabase/config";
export type ContentBlock = { type: string; text?: string; content?: string; url?: string; alt?: string; caption?: string };
export interface ContentRow {
  id: string;
  slug: string;
  title: string;
  excerpt?: string;
  cover_image_url?: string;
  category_name?: string;
  content: ContentBlock[];
  published_at?: string;
}
export interface FaqRow {
  id: string;
  question: string;
  answer: string;
  sort_order: number;
}
type PublicContentRow = ContentRow & { scheduled_at?: string; article_categories?: { name: string } | null };

export const getContent = cache(
  async (table: "pages" | "articles", slug?: string): Promise<ContentRow[]> => {
    if (!isSupabaseConfigured()) return [];
    try {
      const db = createPublicClient();
      const baseQuery = () => {
        const query = db.from(table).select("id,slug,title,content,published_at" +
          (table === "articles" ? ",excerpt,cover_image_url,category_name,scheduled_at,article_categories(name)" : ""));
        return slug ? query.eq("slug", slug) : query;
      };
      const published = baseQuery().eq("status", "published").order("published_at", { ascending: false }).limit(30);
      const now = new Date().toISOString();
      const results = table === "articles"
        ? await Promise.all([
            published.lte("published_at", now),
            baseQuery().eq("status", "draft").lte("scheduled_at", now).order("scheduled_at", { ascending: false }).limit(30),
          ])
        : [await published];
      const rows = results.flatMap(({ data, error }) => {
        if (error) {
          console.warn(`[getContent] Gagal memuat ${table}:`, error.message);
          return [];
        }
        return (data as unknown as PublicContentRow[]) ?? [];
      });
      if (table === "pages") return rows;

      return rows
        .sort((a, b) => (b.published_at ?? b.scheduled_at ?? "").localeCompare(a.published_at ?? a.scheduled_at ?? ""))
        .slice(0, 30).map((row) => {
        const content = Array.isArray(row.content) ? row.content.filter((block) => block && typeof block.type === "string") : [];
        const cover = content.find((block) => block.type === "_cover");
        return {
          ...row,
          published_at: row.published_at ?? row.scheduled_at,
          cover_image_url: cover?.url || row.cover_image_url,
          category_name: row.article_categories?.name || row.category_name,
          content: content.filter((block) => !block.type.startsWith("_")),
        };
      });
    } catch (err) {
      console.warn(`[getContent] Exception saat memuat ${table}:`, err);
      return [];
    }
  },
);
export const getFaqs = cache(async (): Promise<FaqRow[]> => {
  if (!isSupabaseConfigured()) return [];
  try {
    const { data, error } = await createPublicClient()
      .from("faqs")
      .select("id,question,answer,sort_order")
      .eq("is_active", true)
      .order("sort_order");
    if (error) {
      console.warn("[getFaqs] Gagal memuat FAQ:", error.message);
      return [];
    }
    return data ?? [];
  } catch (err) {
    console.warn("[getFaqs] Exception saat memuat FAQ:", err);
    return [];
  }
});

export async function getLandingSections(): Promise<
  {
    id: string;
    section_type: string;
    title: string;
    subtitle: string;
    content: Record<string, unknown>;
  }[]
> {
  if (!isSupabaseConfigured()) return [];
  try {
    const { data, error } = await createPublicClient()
      .from("landing_sections")
      .select("id,section_type,title,subtitle,content")
      .eq("is_active", true)
      .order("sort_order");
    if (error) {
      console.warn("[getLandingSections] Gagal memuat landing sections:", error.message);
      return [];
    }
    return data ?? [];
  } catch (err) {
    console.warn("[getLandingSections] Exception saat memuat landing sections:", err);
    return [];
  }
}
export async function getMenu(
  location: "header" | "footer",
): Promise<{ label: string; href: string }[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const { data, error } = await createPublicClient()
      .from("menus")
      .select("items")
      .eq("location", location)
      .limit(1)
      .maybeSingle();
    if (error) {
      console.warn(`[getMenu] Gagal memuat menu ${location}:`, error.message);
      return [];
    }
    if (!Array.isArray(data?.items)) return [];
    return data.items
      .filter(
        (i: Record<string, unknown>) =>
          typeof i.label === "string" &&
          typeof i.href === "string" &&
          ((i.href.startsWith("/") &&
            !i.href.startsWith("//") &&
            !i.href.includes("\\")) ||
            /^https:\/\//.test(i.href)),
      )
      .map((i: Record<string, string>) => ({ label: i.label, href: i.href }));
  } catch (err) {
    console.warn(`[getMenu] Exception saat memuat menu ${location}:`, err);
    return [];
  }
}

export const getHeaderMenu = () => getMenu("header");
