import { NextResponse } from "next/server";
import { z } from "zod";
import { assertSameOrigin, errorResponse, readJson, RequestError } from "@/lib/security/http";
import { createAdminClient } from "@/lib/supabase/server";

const viewRequest = z.object({ id: z.uuid() }).strict();

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const parsed = viewRequest.safeParse(await readJson(request, 256));
    if (!parsed.success) throw new RequestError("Artikel tidak valid.", 400);
    const db = await createAdminClient();
    const { error } = await db.rpc("record_article_view", { p_id: parsed.data.id });
    if (error) throw new RequestError("Tayangan belum dapat dicatat.", 503);
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return errorResponse(error);
  }
}
