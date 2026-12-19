import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
export async function proxy(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (request.nextUrl.pathname === "/" && code) {
    const callback = new URL("/auth/callback", request.url);
    callback.search = request.nextUrl.search;
    return NextResponse.redirect(callback, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (request.nextUrl.pathname === "/auth/callback") return NextResponse.next();
  return updateSession(request);
}
export const config = {
  matcher: [
    "/",
    "/admin/:path*",
    "/buyer/:path*",
    "/owner/:path*",
    "/api/owner/upload",
    "/api/admin/upload",
    "/sewa/:path*",
    "/armada",
    "/destinasi/:path*",
    "/artikel/:path*",
    "/testimonial",
    "/akun/:path*",
    "/checkout",
    "/pesanan/:path*",
    "/auth/:path*",
  ],
};
