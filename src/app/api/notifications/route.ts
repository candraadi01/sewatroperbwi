import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthUser } from "@/lib/auth/helpers";
import { getNotificationsForUser, saveNotificationState } from "@/lib/services/notifications";
import { assertSameOrigin, readJson, errorResponse, RequestError } from "@/lib/security/http";

const portalSchema = z.enum(["admin", "owner", "buyer"]);
const eventId = z.string().regex(/^[a-zA-Z0-9:-]{1,120}$/);
const eventIds = z.array(eventId).min(1).max(150);

export async function GET(request: Request) {
  try {
    const user = await getAuthUser();
    if (!user) throw new RequestError("Masuk kembali untuk melihat notifikasi.", 401);
    const rawPortal = new URL(request.url).searchParams.get("portal");
    const portal = portalSchema.safeParse(rawPortal ?? (user.roles.includes("admin") ? "admin" : user.roles.includes("owner") ? "owner" : "buyer"));
    if (!portal.success || (portal.data !== "buyer" && !user.roles.includes(portal.data) &&
      !(portal.data === "owner" && user.roles.includes("admin"))))
      throw new RequestError("Akses portal diperlukan.", 403);
    const data = await getNotificationsForUser(user, portal.data);
    return NextResponse.json({ ...data, userId: user.id }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

async function updateState(request: Request, action: "read" | "dismiss") {
  try {
    assertSameOrigin(request);
    const user = await getAuthUser();
    if (!user) throw new RequestError("Masuk kembali untuk memperbarui notifikasi.", 401);
    const url = new URL(request.url);
    const parsed = z.object({ ids: eventIds.optional(), id: eventId.optional(), all: z.boolean().optional(),
      readIds: eventIds.optional(), allIds: eventIds.optional() }).strict()
      .safeParse(url.searchParams.has("id") ? { id: url.searchParams.get("id") } : await readJson(request));
    if (!parsed.success) throw new RequestError("Notifikasi tidak valid.");
    const { ids, id, readIds, allIds } = parsed.data;
    const selected = ids ?? (id ? [id] : action === "read" ? readIds : allIds);
    if (!selected?.length) throw new RequestError("Pilih notifikasi yang akan diperbarui.");
    await saveNotificationState(user.id, selected, action);
    return NextResponse.json({ success: true });
  } catch (error) {
    return errorResponse(error);
  }
}

export function POST(request: Request) {
  return updateState(request, "read");
}

export function DELETE(request: Request) {
  return updateState(request, "dismiss");
}
