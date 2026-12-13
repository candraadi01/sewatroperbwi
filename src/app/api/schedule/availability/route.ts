import { getAuthUser } from "@/lib/auth/helpers";
import { z } from "zod";
import { NextResponse } from "next/server";
import { idSchema } from "@/lib/validations/requests";
import { getScheduleRange } from "@/lib/services/schedule";
import { getAvailabilityProducts, getSearchCalendar, parseSearchPassengers } from "@/lib/services/availability-search";
import { jakartaDate } from "@/lib/utils/date";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const defaultStart = jakartaDate();
    const futureDate = new Date(defaultStart);
    futureDate.setUTCDate(futureDate.getUTCDate() + 45);
    const defaultEnd = futureDate.toISOString().slice(0, 10);

    const start = searchParams.get("start") || defaultStart;
    const end = searchParams.get("end") || defaultEnd;
    const productId = searchParams.get("productId") || undefined;

    if (!z.iso.date().safeParse(start).success || !z.iso.date().safeParse(end).success ||
        end < start || Date.parse(end) - Date.parse(start) > 90 * 86400000 ||
        (productId && !idSchema.safeParse(productId).success)) {
      return NextResponse.json({ success: false, error: "Rentang jadwal tidak valid." }, { status: 400 });
    }
    const legacy = searchParams.get("legacy") === "1";
    if (searchParams.get("catalog") === "1" && !legacy) {
      if (Date.parse(end) - Date.parse(start) > 30 * 86400000)
        return NextResponse.json({ success: false, error: "Pilih satu bulan." }, { status: 400 });
      const passengers = parseSearchPassengers(searchParams.get("peserta"));
      const products = await getAvailabilityProducts({
        includeFleet: true,
        destination: searchParams.get("destinasi")?.slice(0, 100),
      }, passengers);
      const data = await getSearchCalendar(products.map(({ id }) => id), start, end, passengers, true);
      return NextResponse.json({ success: true, data }, { headers: { "Cache-Control": "no-store" } });
    }
    if (legacy) {
      const user = await getAuthUser();
      if (!user?.roles.includes("admin")) return NextResponse.json({ success: false }, { status: 403 });
      if (!productId) return NextResponse.json({ success: false, error: "Pilih paket." }, { status: 400 });
    }
    const data = await getScheduleRange(start, end, productId, legacy);

    return NextResponse.json(
      { success: true, data },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          "Pragma": "no-cache",
          "Expires": "0",
        },
      }
    );
  } catch (error) {
    console.error("[API schedule/availability] Error:", error);
    return NextResponse.json(
      { success: false, error: "Gagal memuat jadwal ketersediaan." },
      { status: 500 }
    );
  }
}
