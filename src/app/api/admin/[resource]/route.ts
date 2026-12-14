import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { getAuthUser } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { resources, resourceSchema } from "@/lib/admin/resources";
import { gallerySectionType, isGalleryImage } from "@/lib/gallery";
import { idSchema } from "@/lib/validations/requests";
import {
  assertSameOrigin,
  readJson,
  RequestError,
  errorResponse,
} from "@/lib/security/http";
import { z } from "zod";

export async function DELETE(request: Request, { params }: { params: Promise<{ resource: string }> }) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user?.roles.includes("admin")) throw new RequestError("Akses Admin diperlukan.", 403);
    if ((await params).resource !== "destinasi") throw new RequestError("Halaman tidak ditemukan.", 404);
    const input = z.object({ id: z.string().uuid() }).strict().safeParse(await readJson(request, 1000));
    if (!input.success) throw new RequestError("Destinasi tidak valid.", 400);
    const db = await createClient();
    const { data, error } = await db.from("destinations").delete().eq("id", input.data.id).select("id").maybeSingle();
    if (error) throw new RequestError("Destinasi belum dapat dihapus.", 409);
    if (!data) throw new RequestError("Destinasi tidak ditemukan.", 404);
    revalidatePath("/", "layout");
    revalidatePath("/admin/destinasi");
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user) throw new RequestError("Masuk terlebih dahulu.", 401);
    if (!user.roles.includes("admin")) throw new RequestError("Akses admin diperlukan.", 403);
    const { resource } = await params;
    if (!["testimoni", "destinasi", "tampilan", "galeri"].includes(resource))
      throw new RequestError("Bagian ini tidak dapat diubah dari aksi publikasi.", 404);
    const input = z.object({ id: idSchema, active: z.boolean() }).strict()
      .safeParse(await readJson(request, 1000));
    if (!input.success) throw new RequestError("Data publikasi tidak valid.", 400);
    const db = await createClient();
    let update = db.from(resources[resource].table).update({ is_active: input.data.active }).eq("id", input.data.id);
    if (resource === "galeri") update = update.eq("section_type", gallerySectionType);
    if (resource === "tampilan") update = update.neq("section_type", gallerySectionType);
    const { data, error } = await update.select("id").maybeSingle();
    if (error) throw new RequestError("Status publikasi belum dapat disimpan.", 409);
    if (!data) throw new RequestError("Konten tidak ditemukan atau tidak dapat diubah.", 404);
    revalidatePath("/", "layout");
    revalidatePath(`/admin/${resource}`);
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ resource: string }> },
) {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user) throw new RequestError("Masuk terlebih dahulu.", 401);
    if (!user.roles.includes("admin"))
      throw new RequestError("Akses admin diperlukan.", 403);
    const { resource } = await params;
    const config = resources[resource];
    if (!config || config.readOnly)
      throw new RequestError("Pengaturan tidak tersedia.", 404);
    const payload = z
      .object({
        id: z.string().optional(),
        values: z.record(z.string(), z.unknown()),
      })
      .strict()
      .safeParse(await readJson(request, 100000));
    if (!payload.success) throw new RequestError("Data tidak valid.");
    const parsed = resourceSchema(config).safeParse(payload.data.values);
    if (!parsed.success)
      throw new RequestError(
        parsed.error.issues
          .map((i) => `${i.path.join(".")}: ${i.message}`)
          .join("; "),
      );
    const values = parsed.data,
      id = resource === "site" ? undefined : payload.data.id;
    if (id && !idSchema.safeParse(id).success)
      throw new RequestError("ID tidak valid.");
    const db = await createClient();
    if (resource === "site") {
      if (
        values.contact_whatsapp &&
        !/^\+?(?:62|0)8\d{7,12}$/.test(String(values.contact_whatsapp))
      )
        throw new RequestError("Nomor WhatsApp tidak valid.");
      if (
        values.contact_email &&
        !z.string().email().safeParse(values.contact_email).success
      )
        throw new RequestError("Email tidak valid.");
      const rows = Object.entries(values).map(([key, value]) => ({
        key,
        value,
        category: key.startsWith("contact_")
          ? "contact"
          : key.startsWith("hero_")
            ? "appearance"
            : "general",
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      }));
      const { error } = await db
        .from("site_settings")
        .upsert(rows, { onConflict: "key" });
      if (error) throw new Error("Settings save failed: " + error.code);
    } else if (resource === "produk") {
      if (
        values.is_owner_approved &&
        (!values.base_price || Number(values.base_price) < 1)
      )
        throw new RequestError("Isi tarif sebelum menyetujui produk.");

      const {
        latitude: rawLat,
        longitude: rawLng,
        location_label: rawLocLabel,
        is_best_seller: bestSeller,
        ...productValues
      } = values as Record<string, unknown>;

      const { data: existing, error: readError } = id
        ? await db.from("products").select("sort_order, default_start_time, is_best_seller")
          .eq("id", id).is("fleet_vehicle_id", null).maybeSingle()
        : { data: null, error: null };
      if (readError || (id && !existing)) throw new RequestError("Paket tidak dapat dimuat.", 404);
      const rpcPayload = {
        ...productValues,
        sort_order: existing?.sort_order ?? 0,
        default_start_time: existing?.default_start_time ?? values.default_start_time ?? "08:00",
      };
      let { data: savedId, error } = await db.rpc("save_admin_catalog_product", {
        p: rpcPayload,
        p_id: id ?? null,
        p_best_seller: bestSeller,
      });
      if (error?.code === "PGRST202") {
        if (bestSeller !== (existing?.is_best_seller ?? false))
          throw new RequestError("Perubahan Best Seller memerlukan pembaruan database katalog.", 409);
        const legacy = await db.rpc("save_admin_product", { p: rpcPayload, p_id: id ?? null });
        savedId = legacy.data;
        error = legacy.error;
      }
      if (error) throw new RequestError("Paket belum tersimpan. Periksa data paket dan coba lagi.", 409);

      const targetId = id || savedId;
      if (targetId) {
        // Simpan koordinat peta produk ke site_settings
        const latNum = Number(rawLat);
        const lngNum = Number(rawLng);
        if (
          rawLat !== null &&
          rawLat !== "" &&
          rawLng !== null &&
          rawLng !== "" &&
          Number.isFinite(latNum) &&
          Number.isFinite(lngNum) &&
          latNum >= -90 &&
          latNum <= 90 &&
          lngNum >= -180 &&
          lngNum <= 180
        ) {
          try {
            const { data: existingSetting } = await db
              .from("site_settings")
              .select("value")
              .eq("key", "product_coordinates")
              .maybeSingle();
            const currentMap = (
              (existingSetting?.value as Record<string, unknown>) ?? {}
            );
            const updatedMap = {
              ...currentMap,
              [String(targetId)]: {
                lat: latNum,
                lng: lngNum,
                label: String(rawLocLabel || "").trim(),
              },
            };
            await db.from("site_settings").upsert(
              {
                key: "product_coordinates",
                value: updatedMap,
                category: "general",
                updated_by: user.id,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "key" }
            );
          } catch {
            // ignore coordinate save error
          }
        }
      }
    } else if (resource === "bisnis") {
      const { error } = await db.rpc("save_business_settings", { p: values });
      if (error)
        throw new Error("Business settings save failed: " + error.code);
      revalidatePath("/buyer/checkout");
    } else {
      let record = values;
      if (resource === "galeri") {
        const { image_url, ...fields } = values;
        if (!isGalleryImage(image_url)) throw new RequestError("Pilih foto perjalanan yang valid.");
        record = { ...fields, section_type: gallerySectionType, content: { image: image_url } };
      }
      if (resource === "promo") {
        values.code = String(values.code).toUpperCase();
        if (values.type === "percent" && Number(values.value) > 10000)
          throw new RequestError("Diskon maksimal 100%.");
        if (String(values.valid_from) >= String(values.valid_until))
          throw new RequestError("Tanggal akhir harus setelah tanggal awal.");
      }
      if (
        resource === "harga" &&
        values.date_start &&
        values.date_end &&
        String(values.date_start) > String(values.date_end)
      )
        throw new RequestError("Rentang tanggal tidak valid.");
      if (
        resource === "artikel" &&
        values.status === "published" &&
        !values.published_at
      )
        values.published_at = new Date().toISOString();
      if (resource === "menu") {
        const menu = z
          .array(
            z.object({
              label: z.string().min(1).max(80),
              href: z
                .string()
                .max(500)
                .refine(
                  (v) =>
                    (v.startsWith("/") &&
                      !v.startsWith("//") &&
                      !v.includes("\\")) ||
                    /^https:\/\//.test(v),
                ),
            }),
          )
          .max(20)
          .safeParse(values.items);
        if (!menu.success) throw new RequestError("Daftar menu tidak valid.");
        values.items = menu.data;
      }
      const table = db.from(config.table);
      let change = id ? table.update(record).eq("id", id) : table.insert(record);
      if (id && resource === "galeri") change = change.eq("section_type", gallerySectionType);
      if (id && resource === "tampilan") change = change.neq("section_type", gallerySectionType);
      const result = await change.select("id").single();
      if (result.error)
        throw new RequestError(
          result.error.code === "23505"
            ? "Data dengan slug/kode yang sama sudah ada."
            : "Data belum tersimpan. Periksa kolom dan migrasi database.",
          409,
        );
    }
    revalidatePath("/", "layout");
    revalidatePath("/sewa");
    revalidatePath("/artikel");
    revalidatePath(`/admin/${resource}`);
    return NextResponse.json({ success: true });
  } catch (e) {
    return errorResponse(e);
  }
}
