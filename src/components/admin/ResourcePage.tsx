import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { resources } from "@/lib/admin/resources";
import { FleetOwnerFilter } from "./FleetOwnerFilter";
import { getAdminFleetOwnership } from "@/lib/services/admin-fleet-ownership";
import { ResourceEditor } from "./ResourceEditor";
import { getSiteSettings } from "@/lib/services/settings";
import { gallerySectionType, isGalleryImage } from "@/lib/gallery";
import { mapProduct, type ProductRow } from "@/lib/services/catalog";
export async function ResourcePage({
  name,
  page = 1,
  showUnpublished = false,
  owner,
}: {
  name: string;
  page?: number;
  showUnpublished?: boolean;
  owner?: string;
}) {
  await requireAdmin();
  const config = resources[name];
  if (!config) notFound();
  const db = await createClient();
  const ownership = name === "produk" ? await getAdminFleetOwnership().catch(() => null) : null;
  const selectedOwner = owner === "admin" || (owner && ownership?.owners.has(owner)) ? owner : "";
  const offset = (Math.max(1, page) - 1) * 30;
  let rows: Record<string, unknown>[] = [],
    errorMessage = "",
    hasMore = false;
  const pageHref = (number: number) => `?page=${number}${showUnpublished ? "&status=nonaktif" : ""}${selectedOwner ? "&owner="+encodeURIComponent(selectedOwner) : ""}`;
  if (name === "site")
    rows = [{ id: "site-settings", ...(await getSiteSettings()) }];
  else {
    let query = db
      .from(config.table)
      .select(
        config.columns ?? (name === "produk" ? "*,pricing_rules(*)" : "*"),
      )
      .order(name === "galeri" || name === "produk" ? "sort_order" : config.order ?? "created_at", { ascending: name === "galeri" || name === "produk" })
      .range(offset, offset + 30);
    if (name === "bisnis") query = query.eq("is_current", true);
    if (name === "produk") {
      query = query.order("name").order("id");
      if (selectedOwner === "admin") query = query.is("fleet_vehicle_id",null);
      else if (selectedOwner) query = query.in("fleet_vehicle_id",ownership?.vehicles.filter(vehicle=>vehicle.owner_id===selectedOwner).map(vehicle=>vehicle.id) ?? []);
      query = showUnpublished ? query.neq("status", "active") : query.eq("status", "active");
    }
    if (name === "galeri") query = query.eq("section_type", gallerySectionType).order("id");
    if (name === "tampilan") query = query.neq("section_type", gallerySectionType);
    const { data, error } = await query;
    if (error)
      errorMessage =
        "Data belum dapat dimuat. Pastikan migrasi 001–005 sudah diterapkan dan akun memiliki role admin.";
    else {
      hasMore = (data?.length ?? 0) > 30;
      rows = (data ?? []).slice(0, 30) as unknown as Record<string, unknown>[];
      if (name === "galeri") rows = rows.map(({ content, ...row }) => {
        const image = (content as { image?: unknown } | null)?.image;
        return { image_url: isGalleryImage(image) ? image : "", ...row };
      });
      if (name === "produk") {
        const { data: coordSetting } = await db
          .from("site_settings")
          .select("value")
          .eq("key", "product_coordinates")
          .maybeSingle();
        const coordMap = (coordSetting?.value ?? {}) as Record<
          string,
          { lat?: number; lng?: number; label?: string }
        >;
        rows = rows.map((r) => {
          const prices = r.pricing_rules as {
            base_price: number;
            priority: number;
            date_start: string | null;
            date_end: string | null;
            applicable_days: number[] | null;
            is_active: boolean;
          }[];
          const price = prices
            .filter((p) => p.is_active && !p.date_start && !p.date_end && !p.applicable_days)
            .sort((a, b) => b.priority - a.priority)[0];
          const savedCoord = coordMap[String(r.id)] || coordMap[String(r.slug)];
          const fleet = ownership?.vehicles.find(vehicle => vehicle.id === r.fleet_vehicle_id);
          const profile = fleet && ownership?.owners.get(fleet.owner_id);
          return {
            ...r,
            catalog_card: mapProduct(r as unknown as ProductRow),
            owner_label: fleet ? profile?.full_name || "Owner" : "Admin",
            owner_email: profile?.email ?? "",
            owner_id: fleet?.owner_id ?? "",
            fleet_fixture: fleet?.is_fixture ?? false,
            owner_inactive: fleet ? profile?.canPublish !== true : false,
            base_price: price?.base_price ?? 0,
            latitude: savedCoord?.lat !== undefined ? String(savedCoord.lat) : "",
            longitude: savedCoord?.lng !== undefined ? String(savedCoord.lng) : "",
            location_label: savedCoord?.label || "",
          };
        });
      }
    }
  }
  const sources = [
    ...new Set(config.fields.flatMap((f) => (f.source ? [f.source] : []))),
  ];
  const options: Record<string, { id: string; name: string }[]> = {};
  for (const table of sources) {
    const { data } = await db
      .from(table)
      .select("id,name")
      .order("name")
      .limit(200);
    options[table] = data ?? [];
  }
  return (
    <div className="space-y-6">
      {name !== "produk" && <header className="pb-5 border-b border-[#e4ebef] dark:border-neutral-800">
        <span className="text-[11px] font-extrabold uppercase tracking-widest text-[#327691] dark:text-[#8abbd0]">
          <LocalizedText text={"Pengelolaan Usaha"} />
        </span>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1e293b] dark:text-neutral-100 tracking-tight mt-1">
          {config.title}
        </h1>
        <p className="text-xs sm:text-sm text-[#64748b] dark:text-neutral-400 mt-1 max-w-2xl leading-relaxed">
          {config.description}
        </p>
        {name === "bisnis" && (
          <Link href="/syarat-ketentuan" target="_blank" rel="noopener noreferrer"
            className="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-[#255b70] underline-offset-4 hover:underline">
            <LocalizedText text={"Lihat syarat sewa yang tayang"} />
          </Link>
        )}
      </header>}
      {name === "produk" && ownership && <FleetOwnerFilter owners={ownership.owners} selected={selectedOwner} action="/admin/produk" includeAdmin status={showUnpublished ? "nonaktif" : undefined}/>}
      {(errorMessage || (name === "produk" && !ownership)) ? (
        <div className="notice-error" role="alert">
          {errorMessage || "Identitas pemilik belum dapat dimuat."}
        </div>
      ) : (
        <ResourceEditor
          key={name + page + JSON.stringify(rows)}
          resourceKey={name}
          config={config}
          rows={rows}
          options={options}
          canOrderCatalog={name === "produk" && !showUnpublished && (!selectedOwner || selectedOwner === "admin") && rows.some(row => !row.fleet_vehicle_id)}
        />
      )}
      <nav className="flex justify-between text-sm">
        {page > 1 ? (
          <Link href={pageHref(page - 1)}><LocalizedText text={"Halaman sebelumnya"} /></Link>
        ) : (
          <span />
        )}
        {hasMore && <Link href={pageHref(page + 1)}><LocalizedText text={"Halaman berikutnya"} /></Link>}
      </nav>
    </div>
  );
}
