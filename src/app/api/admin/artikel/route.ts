import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { articleDisplayStatus } from "@/lib/articles/status";
import { getAuthUser } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { errorResponse, assertSameOrigin, RequestError } from "@/lib/security/http";

// ----------------------------------------------------------------
// Helpers
// ----------------------------------------------------------------
interface Block { type: string; [key: string]: unknown; }

function extractMeta(content: Block[]) {
  const coverBlock  = content.find(b => b.type === "_cover")    as { type: string; url?: string; alt?: string } | undefined;
  const authorBlock = content.find(b => b.type === "_author")   as { type: string; name?: string; role?: string } | undefined;
  const tagsBlock   = content.find(b => b.type === "_tags")     as { type: string; tags?: string[] } | undefined;
  const featBlock   = content.find(b => b.type === "_featured") as { type: string; featured?: boolean } | undefined;
  const canBlock    = content.find(b => b.type === "_canonical") as { type: string; url?: string } | undefined;
  return {
    coverUrl:    coverBlock?.url   ?? null,
    coverAlt:    coverBlock?.alt   ?? "",
    authorName:  authorBlock?.name ?? "Tim Konten",
    authorRole:  authorBlock?.role ?? "Editor",
    tags:        (tagsBlock?.tags  ?? []).join(", "),
    featured:    featBlock?.featured ?? false,
    canonicalUrl: canBlock?.url    ?? "",
  };
}

function readTime(content: Block[]): number {
  const words = content
    .filter(b => !b.type.startsWith("_") && b.type !== "image")
    .map(b => String(b.text ?? b.content ?? "")).join(" ")
    .split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}


// ----------------------------------------------------------------
// GET /api/admin/artikel
// ----------------------------------------------------------------
export async function GET(request: Request) {
  try {
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) throw new RequestError("Akses admin diperlukan.", 403);

    const { searchParams } = new URL(request.url);
    const filterStatus = searchParams.get("status") ?? "semua";
    const q = searchParams.get("q")?.trim().slice(0, 100).toLocaleLowerCase("id") ?? "";
    const db = await createClient();

    const query = db
      .from("articles")
      .select("id, title, slug, excerpt, content, cover_image_url, category_name, status, scheduled_at, published_at, created_at, updated_at, meta_title, meta_description, article_categories(id, name)")
      .order("updated_at", { ascending: false });

    const { data, error } = await query;
    if (error) throw new RequestError("Artikel belum dapat dimuat.", 500);

    const ids = (data ?? []).map((row) => row.id);
    const views = ids.length ? await db.from("article_view_counts").select("article_id,views").in("article_id", ids) : { data: [], error: null };
    const viewCounts = new Map(views.data?.map(({ article_id, views }) => [article_id, views]));
    const now = Date.now();
    const articles = (data ?? []).map(a => {
      const blocks = Array.isArray(a.content) ? (a.content as Block[]).filter((block) => block && typeof block.type === "string") : [];
      const meta = extractMeta(blocks);
      const bodyBlocks = blocks.filter(b => !b.type.startsWith("_"));
      return {
        id: a.id, title: a.title, slug: a.slug, excerpt: a.excerpt ?? "",
        status: articleDisplayStatus(a.status, a.scheduled_at, a.published_at, now),
        views: views.error ? null : viewCounts.get(a.id) ?? 0,
        rawStatus: a.status, scheduledAt: a.scheduled_at, publishedAt: a.published_at,
        updatedAt: a.updated_at, createdAt: a.created_at,
        category: (a.article_categories as { name?: string } | null)?.name || a.category_name || "",
        readTime: readTime(bodyBlocks), blockCount: bodyBlocks.length,
        seoTitle: a.meta_title ?? "", metaDescription: a.meta_description ?? "",
        ...meta,
        coverUrl: meta.coverUrl || a.cover_image_url || null,
      };
    });

    const counts = { semua: articles.length, tayang: 0, draft: 0, terjadwal: 0, arsip: 0 };
    for (const article of articles) counts[article.status]++;
    const filtered = articles.filter((article) =>
      (filterStatus === "semua" || filterStatus === article.status) &&
      (!q || [article.title, article.category, article.authorName].some((value) => value.toLocaleLowerCase("id").includes(q))));
    return NextResponse.json({ articles: filtered, counts }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) { return errorResponse(e); }
}

// ----------------------------------------------------------------
// POST /api/admin/artikel
// ----------------------------------------------------------------
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) throw new RequestError("Akses admin diperlukan.", 403);

    const body = await request.json() as Record<string, unknown>;
    const title = String(body.title ?? "").trim();
    if (!title) throw new RequestError("Judul artikel wajib diisi.", 400);

    const slug = String(body.slug ?? "").trim().toLowerCase()
      .replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-")
      || title.toLowerCase().replace(/[^a-z0-9]+/g, "-");

    const db = await createClient();

    // Build content JSONB
    const bodyBlocks = Array.isArray(body.blocks) ? body.blocks : [];
    const metaBlocks: Block[] = [];
    if (body.coverUrl) metaBlocks.push({ type: "_cover", url: String(body.coverUrl), alt: String(body.coverAlt ?? "") });
    metaBlocks.push({ type: "_author", name: String(body.authorName ?? "Tim Konten"), role: String(body.authorRole ?? "Editor") });
    metaBlocks.push({ type: "_tags", tags: String(body.tags ?? "").split(",").map((t: string) => t.trim()).filter(Boolean) });
    if (body.featured) metaBlocks.push({ type: "_featured", featured: true });
    if (body.canonicalUrl) metaBlocks.push({ type: "_canonical", url: String(body.canonicalUrl) });
    const content = [...metaBlocks, ...bodyBlocks];

    const rawStatus = String(body.status ?? "draft");
    const dbStatus = rawStatus === "terjadwal" ? "draft" : rawStatus === "tayang" ? "published" : rawStatus === "arsip" ? "archived" : "draft";
    const scheduledAt = rawStatus === "terjadwal" && body.scheduledAt ? String(body.scheduledAt) : null;
    if (rawStatus === "terjadwal" && !(scheduledAt && Date.parse(scheduledAt) > Date.now()))
      throw new RequestError("Pilih waktu tayang yang akan datang.", 400);
    const publishedAt = rawStatus === "tayang" ? new Date().toISOString() : null;

    // Category
    let categoryId: string | null = null;
    if (body.category && String(body.category).trim()) {
      const catName = String(body.category).trim();
      const { data: cat } = await db.from("article_categories").select("id").ilike("name", catName).maybeSingle();
      if (cat) { categoryId = cat.id; }
      else {
        const catSlug = catName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        const { data: newCat } = await db.from("article_categories").insert({ name: catName, slug: catSlug }).select("id").single();
        categoryId = newCat?.id ?? null;
      }
    }

    const { data, error } = await db.from("articles").insert({
      title, slug, excerpt: String(body.excerpt ?? ""),
      content, status: dbStatus, scheduled_at: scheduledAt, published_at: publishedAt,
      author_id: user.id, category_id: categoryId,
      cover_image_url: String(body.coverUrl ?? ""), category_name: String(body.category ?? "").trim(),
      meta_title: String(body.seoTitle ?? ""),
      meta_description: String(body.metaDescription ?? ""),
    }).select("id").single();

    if (error) {
      if (error.code === "23505") throw new RequestError("Slug artikel sudah digunakan. Gunakan slug lain.", 409);
      throw new RequestError(`Gagal menyimpan artikel: ${error.message}`, 500);
    }

    revalidatePath("/", "layout");
    return NextResponse.json({ id: data.id, slug }, { status: 201 });
  } catch (e) { return errorResponse(e); }
}
