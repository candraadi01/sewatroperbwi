import { getAuthUser } from "@/lib/auth/helpers";
import { z } from "zod";
import { NextResponse } from "next/server";
import { idSchema } from "@/lib/validations/requests";
import { getScheduleRange } from "@/lib/services/schedule";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const defaultStart = today.toISOString().slice(0, 10);
    const futureDate = new Date(today);
    futureDate.setDate(futureDate.getDate() + 45);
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
