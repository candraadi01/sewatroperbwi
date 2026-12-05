import { canSeeDemoFleet } from "@/lib/services/fleet-demo";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export interface DateScheduleItem {
  date: string; // YYYY-MM-DD
  isAvailable: boolean;
  reason?: string;
  needsConfirmation?: boolean;
  bookedUnits: number;
  maxUnits: number;
  blackoutId?: string;
  globalBlackout?: boolean;
  quotaId?: string;
}

/**
 * Mengambil ketersediaan jadwal tanggal trip dalam rentang tertentu.
 * Dapat dipanggil secara publik (misal untuk homepage HeroSearch & BookingWidget).
 */
export async function getScheduleRange(
  startDate: string,
  endDate: string,
  productId?: string,
  legacy = false
): Promise<DateScheduleItem[]> {
  if (!legacy) {
    if (!productId) return [];
    const db = createPublicClient();
    const { data, error } = await db.rpc("fleet_product_calendar", {
      p_product: productId,
      p_start: startDate,
      p_end: endDate,
      p_include_fixture: await canSeeDemoFleet(),
    });
    if (error) throw new Error("Jadwal armada belum dapat dimuat");
    const dates = Array.isArray(data) ? data as { service_date: string; available_units: number; needs_confirmation: boolean }[] : [];
    return dates.map(({ service_date, available_units, needs_confirmation }) => ({
      date: service_date,
      isAvailable: available_units > 0 || needs_confirmation === true,
      needsConfirmation: needs_confirmation === true,
      bookedUnits: 0,
      maxUnits: available_units,
    }));
  }
  if (!isSupabaseConfigured()) {
    return [];
  }

  try {
    const supabase = await createClient();

    // 1. Ambil blackout dates (tanggal ditutup)
    let blackoutQuery = supabase
      .from("blackout_dates")
      .select("id, product_id, date, reason")
      .gte("date", startDate)
      .lte("date", endDate);

    if (productId) {
      blackoutQuery = blackoutQuery.or(`product_id.is.null,product_id.eq.${productId}`);
    } else {
      blackoutQuery = blackoutQuery.is("product_id", null);
    }

    // 2. Ambil sales quotas (kapasitas harian)
    let quotaQuery = supabase
      .from("sales_quotas")
      .select("id, product_id, date, max_units, booked_units")
      .gte("date", startDate)
      .lte("date", endDate);

    if (productId) {
      quotaQuery = quotaQuery.eq("product_id", productId);
    }

    // 3. Ambil jumlah booking aktif yang sudah masuk
    let bookingsQuery = supabase
      .from("bookings")
      .select("service_date, num_units, status, product_id")
      .gte("service_date", startDate)
      .lte("service_date", endDate)
      .in("status", ["pending_review", "approved", "pending_payment", "payment_received", "confirmed", "in_progress", "completed"]);

    if (productId) {
      bookingsQuery = bookingsQuery.eq("product_id", productId);
    }

    const [blackoutsRes, quotasRes, bookingsRes] = await Promise.all([
      blackoutQuery,
      quotaQuery,
      bookingsQuery,
    ]);

    if (blackoutsRes.error || quotasRes.error || bookingsRes.error) throw new Error("Data jadwal belum dapat dimuat.");
    const blackoutMap = new Map<string, { id: string; reason: string; global: boolean }>();
    (blackoutsRes.data || []).forEach((b) => {
      // Prioritaskan spesifik produk jika ada
      if (b.product_id === productId || !blackoutMap.has(b.date)) {
        blackoutMap.set(b.date, { id: b.id, reason: b.reason || "", global: b.product_id === null });
      }
    });

    const quotaMap = new Map<string, { id: string; maxUnits: number; bookedUnits: number }>();
    (quotasRes.data || []).forEach((q) => {
      if (q.product_id === productId || !quotaMap.has(q.date)) {
        quotaMap.set(q.date, { id: q.id, maxUnits: q.max_units, bookedUnits: q.booked_units });
      }
    });

    const activeBookingsCount = new Map<string, number>();
    (bookingsRes.data || []).forEach((b) => {
      const current = activeBookingsCount.get(b.service_date) || 0;
      activeBookingsCount.set(b.service_date, current + (b.num_units || 1));
    });

    // Buat daftar tanggal dari startDate ke endDate
    const result: DateScheduleItem[] = [];
    const curr = new Date(startDate);
    const end = new Date(endDate);

    while (curr <= end) {
      const dateStr = curr.toISOString().slice(0, 10);
      const isBlackout = blackoutMap.has(dateStr);
      const quota = quotaMap.get(dateStr);
      const booked = quota?.bookedUnits ?? activeBookingsCount.get(dateStr) ?? 0;
      const max = quota?.maxUnits ?? 0;

      result.push({
        date: dateStr,
        isAvailable: !isBlackout && (max === 0 || booked < max),
        reason: isBlackout
          ? blackoutMap.get(dateStr)?.reason || "Jadwal ditutup oleh pengelola"
          : max > 0 && booked >= max
          ? "Kuota paket penuh"
          : undefined,
        bookedUnits: booked,
        maxUnits: max,
        blackoutId: blackoutMap.get(dateStr)?.id,
        globalBlackout: blackoutMap.get(dateStr)?.global,
        quotaId: quota?.id,
      });

      curr.setUTCDate(curr.getUTCDate() + 1);
    }

    return result;
  } catch (err) {
    console.error("[getScheduleRange] Error fetching schedule:", err);
    throw err;
  }
}

/**
 * Memperbarui pengaturan jam keberangkatan katalog produk
 */
export async function updateProductDepartureSettings(
  productId: string,
  defaultStartTime: string
): Promise<{ success: boolean; message: string }> {
  const supabase = await createClient();
  const { error } = await supabase
    .from("products")
    .update({ default_start_time: defaultStartTime })
    .eq("id", productId);

  if (error) {
    throw new Error(`Gagal menyimpan jam keberangkatan: ${error.message}`);
  }

  return {
    success: true,
    message: `Jam keberangkatan katalog berhasil diperbarui ke: ${defaultStartTime} WIB`,
  };
}

/** Perubahan satu atau beberapa tanggal, selalu untuk satu paket. */
export async function bulkSetDateAvailability(params: {
  dates: string[];
  isAvailable: boolean;
  reason?: string;
  maxUnits?: number;
  productId: string;
}): Promise<{ count: number }> {
  const db = await createClient();
  if (!params.isAvailable) {
    const { error } = await db.from("blackout_dates").upsert(params.dates.map((date) => ({
      date, product_id: params.productId, reason: params.reason || "Jadwal ditutup oleh Admin",
    })), { onConflict: "product_id,date" });
    if (error) throw error;
  } else {
    if (params.maxUnits !== undefined) {
      const { error } = await db.from("sales_quotas").upsert(params.dates.map((date) => ({
        date, product_id: params.productId, max_units: params.maxUnits,
      })), { onConflict: "product_id,date" });
      if (error) throw error;
    }
    const { error } = await db.from("blackout_dates").delete()
      .eq("product_id", params.productId).in("date", params.dates);
    if (error) throw error;
  }
  return { count: params.dates.length };
}
