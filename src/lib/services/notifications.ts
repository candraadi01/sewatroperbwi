import { createClient, createAdminClient } from "@/lib/supabase/server";
import type { AuthUser } from "@/lib/auth/helpers";
import { formatIDR } from "@/lib/utils/currency";

export type NotificationPortal = "buyer" | "admin" | "owner";
type Event = { id: string; title: string; message: string; type: "booking" | "payment" | "fleet" | "system"; href: string; createdAt: string; read?: boolean };
type BookingRef = { booking_code: string; service_date: string; updated_at: string; status: string };
type BookingEvent = { id: string; created_at: string; bookings: { booking_code: string } };

function relativeTime(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 60000));
  if (minutes < 1) return "Baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} jam lalu`;
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" }).format(new Date(value));
}

function rows<T>({ data, error }: { data: T[] | null; error: unknown }): T[] {
  if (error) throw new Error("Data notifikasi belum dapat dimuat.");
  return data ?? [];
}

const buyerStatuses: Record<string, string> = {
  approved: "Booking disetujui",
  confirmed: "Trip dikonfirmasi",
  cancelled_by_admin: "Booking dibatalkan",
  cancelled_by_buyer: "Pembatalan booking tercatat",
  refund_pending: "Pengembalian dana diproses",
  refunded: "Pengembalian dana selesai",
};

const businessStatus: Record<string, string> = {
  published: "Armada disetujui",
  rejected: "Pengajuan armada ditolak",
  inactive: "Publikasi armada dinonaktifkan",
};
const payoutStatus: Record<string, string> = {
  approved: "Pengajuan pencairan disetujui",
  transferred: "Pencairan selesai",
  rejected: "Pengajuan pencairan ditolak",
};

function bookingHref(portal: "buyer" | "admin", code: string) {
  return portal === "admin" ? "/admin/pesanan?q=" + encodeURIComponent(code) : "/buyer/pesanan/" + encodeURIComponent(code);
}

export async function getNotificationsForUser(user: AuthUser, portal: NotificationPortal) {
  const db = await createClient();
  const events: Event[] = [];

  if (portal === "admin" || portal === "buyer") {
    const history = db.from("booking_status_history").select("id,old_status,new_status,created_at,bookings!inner(booking_code)")
      .in("new_status", portal === "buyer" ? Object.keys(buyerStatuses) : ["cancelled_by_buyer"])
      .order("created_at", { ascending: false }).limit(30);
    const payments = db.from("payment_ledger").select("id,amount,created_at,bookings!inner(booking_code)")
      .eq("entry_type", "payment").order("created_at", { ascending: false }).limit(20);
    if (portal === "buyer") {
      history.eq("bookings.user_id", user.id);
      payments.eq("bookings.user_id", user.id);
    }
    const [historyResult, paymentResult] = await Promise.all([history, payments]);
    for (const event of rows(historyResult) as unknown as (BookingEvent & { old_status: string | null; new_status: string })[]) {
      const code = event.bookings.booking_code;
      const title = event.new_status === "cancelled_by_admin" && event.old_status === "pending_review"
        ? "Booking ditolak" : buyerStatuses[event.new_status];
      events.push({ id: `status-${event.id}`, title: portal === "admin" ? "Pesanan dibatalkan pelanggan" : title,
        message: `Pesanan ${code}.`,
        href: bookingHref(portal, code), type: "booking", createdAt: event.created_at });
    }
    for (const event of rows(paymentResult) as unknown as (BookingEvent & { amount: number })[]) {
      const code = event.bookings.booking_code;
      events.push({ id: `paid-${event.id}`, title: "Pembayaran terverifikasi", message: `${formatIDR(event.amount)} untuk pesanan ${code}.`,
        href: bookingHref(portal, code), type: "payment", createdAt: event.created_at });
    }
  }

  if (portal === "admin") {
    const [bookings, payouts, fleet, cancellations] = await Promise.all([
      db.from("bookings").select("id,booking_code,created_at").eq("status", "pending_review").order("created_at", { ascending: false }).limit(25),
      db.from("payout_requests").select("id,amount,requested_at").eq("status", "pending").not("payment_environment", "is", null).order("requested_at", { ascending: false }).limit(15),
      db.from("fleet_vehicles").select("id,draft,updated_at").eq("publication_status", "pending").order("updated_at", { ascending: false }).limit(15),
      db.from("booking_cancellation_requests").select("booking_id,created_at,bookings!inner(booking_code)")
        .eq("status", "pending").order("created_at", { ascending: false }).limit(15),
    ]);
    for (const row of rows(bookings)) events.push({ id: `request-${row.id}`, title: "Booking baru menunggu tinjauan",
      message: `Periksa pesanan ${row.booking_code}.`, type: "booking", href: bookingHref(portal, row.booking_code), createdAt: row.created_at });
    for (const row of rows(payouts)) events.push({ id: `payout-request-${row.id}`, title: "Pengajuan pencairan saldo",
      message: `Mitra mengajukan pencairan ${formatIDR(row.amount)}.`, type: "payment", href: "/admin/penarikan", createdAt: row.requested_at });
    for (const row of rows(fleet)) events.push({ id: `publication-request-${row.id}-${Date.parse(row.updated_at)}`, title: "Publikasi armada menunggu tinjauan",
      message: row.draft?.name || "Ada armada baru yang diajukan.", type: "fleet", href: "/admin/armada", createdAt: row.updated_at });
    for (const row of rows(cancellations) as unknown as (Omit<BookingEvent, "id"> & { booking_id: string })[]) {
      const code = row.bookings.booking_code;
      events.push({ id: `cancellation-request-${row.booking_id}`, title: "Pengajuan pembatalan",
        message: `Periksa pesanan ${code}.`, type: "booking", href: bookingHref(portal, code), createdAt: row.created_at });
    }
  }

  if (portal === "owner") {
    const adminDb = await createAdminClient();
    const [fleet, payouts, trips] = await Promise.all([
      db.from("fleet_vehicles").select("id,draft,publication_status,updated_at").eq("owner_id", user.id)
        .in("publication_status", Object.keys(businessStatus)).order("updated_at", { ascending: false }).limit(15),
      db.from("payout_requests").select("id,status,amount,processed_at,requested_at").eq("owner_id", user.id)
        .in("status", Object.keys(payoutStatus)).not("payment_environment", "is", null).order("processed_at", { ascending: false }).limit(15),
      adminDb.from("fleet_booking_units").select("vehicle_id,vehicle_name,bookings!inner(booking_code,service_date,updated_at,status)")
        .eq("owner_id", user.id).in("bookings.status", ["pending_review", "payment_received", "confirmed", "in_progress", "completed", "cancelled_by_buyer", "cancelled_by_admin"])
        .order("updated_at", { referencedTable: "bookings", ascending: false }).limit(20),
    ]);
    for (const row of rows(fleet)) events.push({ id: `publication-${row.id}-${row.publication_status}-${Date.parse(row.updated_at)}`, title: businessStatus[row.publication_status],
      message: row.draft?.name || "Status publikasi berubah.", type: "fleet", href: "/owner/armada", createdAt: row.updated_at });
    for (const row of rows(payouts)) events.push({ id: `payout-${row.id}-${row.status}`, title: payoutStatus[row.status],
      message: `Pengajuan pencairan ${formatIDR(row.amount)}.`, type: "payment", href: "/owner/tarik-dana", createdAt: row.processed_at || row.requested_at });
    for (const row of rows(trips) as unknown as { vehicle_id: string; vehicle_name: string; bookings: BookingRef }[]) {
      const booking = row.bookings;
      const pending = booking.status === "pending_review";
      const cancelled = booking.status === "cancelled_by_buyer" || booking.status === "cancelled_by_admin";
      const prefix = pending ? "trip-request" : cancelled ? "trip-cancelled" : "trip";
      const title = pending ? "Pesanan baru untuk armada" : cancelled ? "Pesanan armada dibatalkan" : "Armada dijadwalkan untuk trip";
      events.push({ id: `${prefix}-${row.vehicle_id}-${booking.booking_code}`, title,
        message: `${row.vehicle_name} · ${booking.service_date}.`, type: "fleet", href: "/owner/transaksi", createdAt: booking.updated_at });
    }
  }

  const outbox = rows(await db.from("notification_outbox").select("id,subject,body,is_read,created_at")
    .eq("recipient_id", user.id).eq("channel", "in_app").order("created_at", { ascending: false }).limit(20));
  for (const row of outbox) {
    const code = (row.subject + " " + row.body).match(/TRP-\d{8}-[A-Z0-9]{10}/)?.[0];
    if (code && events.some((event) => event.type === "booking" && event.href.endsWith(code) &&
      /disetujui|ditolak/.test(row.subject.toLowerCase()) && event.title.toLowerCase().endsWith(row.subject.toLowerCase().split(" ").at(-1) ?? ""))) continue;
    const href = portal === "owner" ? "/owner/armada" : code ? bookingHref(portal, code) : `/${portal}/pesanan`;
    events.push({ id: row.id, title: row.subject || "Pemberitahuan", message: row.body, type: "system", href, createdAt: row.created_at, read: row.is_read });
  }

  if (!events.length) return { notifications: [], unreadCount: 0 };
  const state = rows(await db.from("portal_notification_state").select("event_id,action")
    .eq("user_id", user.id).in("event_id", events.map(({ id }) => id)));
  const read = new Set(state.filter(({ action }) => action === "read").map(({ event_id }) => event_id));
  const dismissed = new Set(state.filter(({ action }) => action === "dismiss").map(({ event_id }) => event_id));
  const notifications = events.filter(({ id }) => !dismissed.has(id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((event) => ({ ...event, read: Boolean(event.read || read.has(event.id)), time: relativeTime(event.createdAt) }));
  return { notifications, unreadCount: notifications.filter((event) => !event.read).length };
}

export async function saveNotificationState(userId: string, ids: string[], action: "read" | "dismiss") {
  const db = await createClient();
  const { error } = await db.from("portal_notification_state")
    .upsert([...new Set(ids)].map((event_id) => ({ user_id: userId, event_id, action })),
      { onConflict: "user_id,event_id,action", ignoreDuplicates: true });
  if (error) throw new Error("Status notifikasi belum dapat disimpan.");
}
