export function articleDisplayStatus(status: string, scheduledAt: string | null, publishedAt: string | null, now = Date.now()): "arsip" | "draft" | "terjadwal" | "tayang" {
  if (status === "archived") return "arsip";
  const date = status === "published" ? publishedAt : status === "draft" ? scheduledAt : null;
  const timestamp = date ? Date.parse(date) : NaN;
  if (!Number.isFinite(timestamp)) return "draft";
  return timestamp > now ? "terjadwal" : "tayang";
}
