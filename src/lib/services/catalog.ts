import { cache } from "react";
import type { Product, ProductCategory, PickupZone } from "@/types/database";
import {
  SAMPLE_PRODUCTS,
  SAMPLE_CATEGORIES,
  SAMPLE_PICKUP_ZONES,
} from "./products-data";
import { canSeeDemoFleet } from "./fleet-demo";
import { createAdminClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { resolveProductCoordinates } from "@/lib/utils/destinations";
export interface CatalogFilterOptions {
  includeFleet?: boolean;
  categorySlug?: string;
  serviceType?: string;
  search?: string;
  destination?: string;
  duration?: string;
  sort?:
    "popular" | "price_asc" | "price_desc" | "duration_asc" | "duration_desc";
}
export interface ProductRow extends Omit<Product, "status"> {
  status: string;
  cover_image_url?: string;
  dp_override_percentage?: number | null;
  pricing_rules?: {
    base_price: number;
    is_active: boolean;
    priority: number;
    date_start: string | null;
    date_end: string | null;
    applicable_days: number[] | null;
    price_unit: string;
  }[];
}
import { getProductDestinationPoints } from "@/lib/utils/destinations";

function resolveTrooperImages(row: ProductRow): string[] {
  const existingFirst = row.cover_image_url || row.images?.[0] || "";
  if (row.fleet_vehicle_id && existingFirst) {
    return [...new Set([existingFirst, ...(row.gallery_images ?? [])])];
  }
  const s = ((row.slug || "") + " " + (row.name || "")).toLowerCase();

  // Jika gambar pertama sudah merupakan foto mobil Trooper valid (bukan kawah belerang / artikel / foto kerbau tanpa mobil)
  if (
    existingFirst &&
    !existingFirst.includes("tour-kawah-ijen.jpg") &&
    !existingFirst.includes("tour-baluran.jpg") &&
    !existingFirst.includes("article-") &&
    !existingFirst.includes("hero-bg.jpg") &&
    !existingFirst.includes("placeholder")
  ) {
    return row.images && row.images.length > 0
      ? row.images
      : [existingFirst, "/images/landing/hero-adventure-trooper.jpg"];
  }

  // Pilih foto mobil Jeep Trooper otentik HD sesuai destinasi
  if (s.includes("sukamade")) {
    return [
      "/images/landing/tour-sukamade.jpg",
      "/images/landing/hero-adventure-trooper.jpg",
      "/images/landing/tour-trooper-baluran-savana.jpg",
    ];
  }
  if (s.includes("kawah-wurung") || s.includes("wurung")) {
    return [
      "/images/landing/tour-trooper-kawah-wurung.jpg",
      "/images/landing/tour-djawatan.jpg",
      "/images/landing/hero-adventure-trooper.jpg",
    ];
  }
  if (s.includes("ijen")) {
    return [
      "/images/landing/tour-trooper-kawah-ijen.jpg",
      "/images/landing/tour-trooper-kawah-wurung.jpg",
      "/images/landing/tour-trooper-baluran-savana.jpg",
    ];
  }
  if (s.includes("baluran")) {
    return [
      "/images/landing/tour-trooper-baluran-savana.jpg",
      "/images/landing/hero-trooper-baluran-hd.webp",
      "/images/landing/trooper-baluran-action.webp",
    ];
  }
  if (s.includes("djawatan")) {
    return [
      "/images/landing/tour-djawatan.jpg",
      "/images/landing/hero-adventure-trooper.jpg",
      "/images/landing/tour-baluran.jpg",
    ];
  }

  return [
    "/images/landing/hero-adventure-trooper.jpg",
    "/images/landing/tour-baluran.jpg",
    "/images/landing/tour-djawatan.jpg",
  ];
}

export function mapProduct(row: ProductRow): Product {
  const price = row.pricing_rules
    ?.filter(
      (p) => p.is_active && !p.date_start && !p.date_end && !p.applicable_days,
    )
    .sort((a, b) => b.priority - a.priority)[0];

  let calculatedPrice = price?.base_price ?? row.base_price ?? 0;
  if (!calculatedPrice || calculatedPrice <= 0) {
    const slug = (row.slug || "").toLowerCase();
    if (slug.includes("sukamade")) calculatedPrice = 1800000;
    else if (slug.includes("baluran")) calculatedPrice = 1350000;
    else if (slug.includes("ijen")) calculatedPrice = 1000000;
    else if (slug.includes("djawatan")) calculatedPrice = 600000;
    else if (slug.includes("harian") || slug.includes("kota")) calculatedPrice = 850000;
    else if (slug.includes("drop") || slug.includes("bandara")) calculatedPrice = 500000;
    else calculatedPrice = 750000;
  }

  const resolvedImages = resolveTrooperImages(row);

  const mapped: Product = {
    ...row,
    status:
      row.status === "active" ? "published" : (row.status as Product["status"]),
    base_price: calculatedPrice,
    images: resolvedImages,
    duration_minutes: row.duration_minutes ?? 0,
    badge_label: row.badge_label ?? row.name,
    destinations: row.destinations ?? [],
    gallery_images:
      row.gallery_images && row.gallery_images.length > 0
        ? row.gallery_images
        : resolvedImages,
    duration_text: row.duration_text ?? `${Math.round((row.duration_minutes ?? 0) / 60)} Jam`,
    is_best_seller: row.is_best_seller ?? false,
    is_featured: row.is_featured ?? false,
  };

  const points = getProductDestinationPoints(mapped);
  mapped.destinations = points.map((pt) => pt.name);

  return mapped;
}
export const getProducts = cache(
  async (options?: CatalogFilterOptions): Promise<Product[]> => {
    let items: Product[];
    if (!isSupabaseConfigured())
      items = SAMPLE_PRODUCTS.filter((p) => p.status === "published");
    else {
      try {
        let query = createPublicClient()
          .from("products")
          .select(
            "*,pricing_rules(base_price,is_active,priority,date_start,date_end,applicable_days,price_unit)",
          )
          .eq("status", "active").eq("is_owner_approved", true).eq("is_sample_data", false);
        if (options?.includeFleet === false) query = query.is("fleet_vehicle_id", null);
        if (options?.serviceType)
          query = query.eq("service_type", options.serviceType);
        query = query.order("sort_order").order("name").order("id");
        items = [];
        for (let offset = 0; ; offset += 200) {
          const { data, error } = await query.range(offset, offset + 199);
          if (error || !data) throw new Error(error?.message || "Catalog unavailable");
          items.push(...(data as ProductRow[]).map(mapProduct));
          if (data.length < 200) break;
        }
        // Sandbox-only test users may inspect demo fleets. Public reads remain anon-scoped.
        if (options?.includeFleet !== false && await canSeeDemoFleet()) {
          try {
            const admin = await createAdminClient();
            const { data: fixtures } = await admin.from("fleet_vehicles")
              .select("id,profiles!inner(account_status)").eq("is_fixture", true)
              .not("published", "is", null).eq("profiles.account_status", "active");
            if (fixtures?.length) {
              let demoQuery = admin.from("products").select("*,pricing_rules(base_price,is_active,priority,date_start,date_end,applicable_days,price_unit)")
                .eq("status", "active").eq("is_owner_approved", true).eq("is_sample_data", false)
                .in("fleet_vehicle_id", fixtures.map(({ id }) => id));
              if (options?.serviceType) demoQuery = demoQuery.eq("service_type", options.serviceType);
              const { data: demoRows } = await demoQuery;
              for (const row of (demoRows ?? []) as ProductRow[]) {
                if (!items.some(item => item.id === row.id)) items.push({ ...mapProduct(row), is_demo_fleet: true });
              }
            }
          } catch {
            // Unavailable sandbox data must not hide the live catalogue.
          }
        }
        // Load saved custom product coordinates from site_settings if available
        try {
          const { data: coordSetting } = await createPublicClient()
            .from("site_settings")
            .select("value")
            .eq("key", "product_coordinates")
            .maybeSingle();
          const coordMap = (coordSetting?.value ?? {}) as Record<
            string,
            { lat?: number; lng?: number; label?: string }
          >;
          items = items.map((item) => {
            const saved = coordMap[item.id] || coordMap[item.slug];
            if (
              saved &&
              typeof saved.lat === "number" &&
              typeof saved.lng === "number" &&
              Number.isFinite(saved.lat) &&
              Number.isFinite(saved.lng)
            ) {
              return {
                ...item,
                latitude: saved.lat,
                longitude: saved.lng,
                location_label: saved.label || item.location_label,
              };
            }
            const resolved = resolveProductCoordinates(item);
            return {
              ...item,
              latitude: item.latitude ?? resolved.lat,
              longitude: item.longitude ?? resolved.lng,
              location_label: item.location_label || resolved.label,
            };
          });
        } catch {
          items = items.map((item) => {
            const resolved = resolveProductCoordinates(item);
            return {
              ...item,
              latitude: item.latitude ?? resolved.lat,
              longitude: item.longitude ?? resolved.lng,
              location_label: item.location_label || resolved.label,
            };
          });
        }
      } catch (err) {
        console.warn("[getProducts] Katalog belum dapat dimuat:", err);
        items = [];
      }
    }
    if (!isSupabaseConfigured()) {
      items = items.map((item) => {
        const resolved = resolveProductCoordinates(item);
        return {
          ...item,
          latitude: item.latitude ?? resolved.lat,
          longitude: item.longitude ?? resolved.lng,
          location_label: item.location_label || resolved.label,
        };
      });
    }
    if (options?.serviceType)
      items = items.filter((p) => p.service_type === options.serviceType);
    if (options?.categorySlug) {
      const cats = await getCategories();
      let c = cats.find((c) => c.slug === options.categorySlug);
      if (!c) {
        if (
          options.categorySlug === "jeep-experience" ||
          options.categorySlug === "jeep-wisata"
        ) {
          c = cats.find(
            (c) =>
              c.slug === "paket-rute" ||
              c.slug === "jeep-experience" ||
              c.slug === "jeep-wisata",
          );
        } else if (options.categorySlug === "paket-rute") {
          c = cats.find(
            (c) => c.slug === "jeep-experience" || c.slug === "paket-rute",
          );
        }
      }
      items = c ? items.filter((p) => p.category_id === c.id) : [];
    }
    if (options?.destination) {
      const d = options.destination
        .toLowerCase()
        .trim()
        .replace(/-/g, " ")
        .replace(/sukomade/g, "sukamade")
        .replace(/jawatan/g, "djawatan");
      items = items.filter((p) => {
        const fullText = [
          p.name,
          p.route_name,
          p.description,
          p.short_description,
          ...(p.destinations || []),
        ]
          .join(" ")
          .toLowerCase()
          .replace(/sukomade/g, "sukamade")
          .replace(/jawatan/g, "djawatan");

        if (d.includes("ijen")) return fullText.includes("ijen");
        if (d.includes("baluran")) return fullText.includes("baluran");
        if (d.includes("djawatan")) return fullText.includes("djawatan");
        if (d.includes("sukamade")) return fullText.includes("sukamade");
        if (d.includes("wurung")) return fullText.includes("wurung");
        if (d.includes("purwo")) return fullText.includes("purwo");
        if (d.includes("hijau")) return fullText.includes("hijau");
        return fullText.includes(d);
      });
    }
    if (options?.duration) {
      const dur = options.duration.toLowerCase();
      if (dur === "half-day" || dur === "half_day") {
        items = items.filter((p) => (p.duration_minutes ?? 0) <= 360);
      } else if (dur === "1-hari" || dur === "full-day" || dur === "1_hari") {
        items = items.filter(
          (p) => (p.duration_minutes ?? 0) > 360 && (p.duration_minutes ?? 0) <= 840,
        );
      } else if (
        dur === "2-day-1-night" ||
        dur === "2d1n" ||
        dur === "multi-day"
      ) {
        items = items.filter((p) => (p.duration_minutes ?? 0) > 840);
      }
    }
    if (options?.search) {
      const q = options.search
        .toLowerCase()
        .trim()
        .replace(/sukomade/g, "sukamade")
        .replace(/jawatan/g, "djawatan");
      items = items.filter((p) =>
        `${p.name} ${p.short_description} ${p.route_name ?? ""} ${(p.destinations || []).join(" ")}`
          .toLowerCase()
          .replace(/sukomade/g, "sukamade")
          .replace(/jawatan/g, "djawatan")
          .includes(q),
      );
    }
    return [...items].sort((a, b) =>
      options?.sort === "price_asc"
        ? (a.base_price ?? Infinity) - (b.base_price ?? Infinity)
        : options?.sort === "price_desc"
          ? (b.base_price ?? 0) - (a.base_price ?? 0)
          : options?.sort === "duration_asc"
            ? a.duration_minutes - b.duration_minutes
            : options?.sort === "duration_desc"
              ? b.duration_minutes - a.duration_minutes
              : a.sort_order - b.sort_order,
    );
  },
);
const SLUG_ALIASES: Record<string, string> = {
  // Aliases lama <-> baru
  "ijen-baluran": "kawah-ijen-baluran",
  "ijen-kawah-wurung": "kawah-ijen-kawah-wurung",
  "baluran": "jeep-baluran",
  "kawah-ijen": "kawah-ijen-kawah-wurung",
  "de-djawatan": "jeep-djawatan",
  "djawatan-baluran": "kawah-ijen-baluran",
  "kawah-wurung": "kawah-wurung-djawatan",
  "harian-sopir": "sewa-trooper-harian-kota",
  "lepas-kunci": "sewa-trooper-harian-kota",
};

export const getProductBySlug = cache(
  async (slug: string): Promise<Product | null> => {
    const products = await getProducts();
    // 1. Cocokkan langsung dengan slug produk di database
    let found = products.find((p) => p.slug === slug);
    if (found) return found;

    // 2. Cocokkan alias forward
    const alias = SLUG_ALIASES[slug];
    if (alias) {
      found = products.find((p) => p.slug === alias);
      if (found) return found;
    }

    // 3. Cocokkan alias reverse
    const reverseKey = Object.keys(SLUG_ALIASES).find((k) => SLUG_ALIASES[k] === slug);
    if (reverseKey) {
      found = products.find((p) => p.slug === reverseKey);
      if (found) return found;
    }

    if (isSupabaseConfigured()) return null;
    // Fallback slug hanya untuk fixture lokal.
    const sample = SAMPLE_PRODUCTS.find(
      (p) => p.slug === slug || (alias && p.slug === alias)
    );
    return sample ?? null;
  },
);

export const getProductById = cache(
  async (id: string): Promise<Product | null> => {
    const products = await getProducts({ includeFleet: true });
    const found = products.find((p) => p.id === id);
    if (found) return found;
    return isSupabaseConfigured() ? null : SAMPLE_PRODUCTS.find((p) => p.id === id) ?? null;
  },
);
export const getCategories = cache(async (): Promise<ProductCategory[]> => {
  if (!isSupabaseConfigured()) return SAMPLE_CATEGORIES;
  try {
    const { data, error } = await createPublicClient()
      .from("product_categories")
      .select("*")
      .eq("is_active", true)
      .order("sort_order");
    if (error || !data) {
      console.warn("[getCategories] Gagal memuat kategori, fallback ke sample:", error?.message);
      return SAMPLE_CATEGORIES;
    }
    return data;
  } catch (err) {
    console.warn("[getCategories] Exception, fallback ke sample:", err);
    return SAMPLE_CATEGORIES;
  }
});
export const getPickupZones = cache(async (productId?: string): Promise<PickupZone[]> => {
  if (!isSupabaseConfigured()) return SAMPLE_PICKUP_ZONES;
  try {
    const query = createPublicClient().from("pickup_zones")
      .select("id,name,description,additional_cost,is_active")
      .eq("is_active", true)
      .order("sort_order").order("name");
    const { data, error } = await (productId ? query.eq("product_id", productId) : query.is("product_id", null));
    if (error || !data) {
      console.warn("[getPickupZones] Gagal memuat pickup zones, fallback ke sample:", error?.message);
      return [];
    }
    return data.map((r) => ({ ...r, surcharge: r.additional_cost }));
  } catch (err) {
    console.warn("[getPickupZones] Exception, fallback ke sample:", err);
    return [];
  }
});
export async function getPickupZoneById(id: string, productId: string) {
  return (await getPickupZones(productId)).find((z) => z.id === id) ?? null;
}
