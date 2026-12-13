import { createClient, createAdminClient } from "@/lib/supabase/server";
import { getAuthUser } from "@/lib/auth/helpers";
import { createSnapTransaction, isMidtransCheckoutForMode } from "@/lib/midtrans/snap";
import { RequestError } from "@/lib/security/http";
import { getMidtransCheckoutEnvironment } from "@/lib/midtrans/mode";
import type { VerifiedBookingPayment } from "@/lib/booking-documents";
import { readFleetColors, type FleetColor } from "@/lib/fleet-color-options";

export interface BookingRecord {
  id: string;
  database_id: string;
  product_id: string;
  product_name: string;
  preferred_color?: FleetColor;
  service_date: string;
  start_time: string;
  num_units: number;
  num_passengers: number;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  pickup_address: string;
  payment_choice: string;
  total_amount: number;
  amount_to_pay: number;
  dp_amount: number;
  initial_payment_deadline?: string;
  locked_initial_payment?: { choice: "dp" | "full"; amount: number };
  remaining_amount: number;
  amount_paid: number;
  payment_status: string;
  booking_status: string;
  created_at: string;
  confirmation_deadline?: string;
  balance_deadline?: string;
  payment_url?: string;
  notes: string;
  approved_at?: string;
  approved_by?: string;
  approval_expires_at?: string;
  rejected_at?: string;
  rejection_reason?: string;
  assigned_driver_name?: string;
  assigned_driver_phone?: string;
  assigned_vehicle_plate?: string;
  assigned_vehicle_model?: string;
}
export interface StoredBooking {
  id: string;
  booking_code: string;
  user_id: string;
  product_id: string;
  product_snapshot: { name?: string; product_name?: string; preferred_color?: unknown };
  service_date: string;
  start_time: string;
  num_units: number;
  num_passengers: number;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  pickup_address: string;
  payment_choice: string;
  total_amount: number;
  dp_amount: number;
  outstanding: number;
  amount_paid: number;
  status: string;
  created_at: string;
  notes: string;
  confirmation_deadline?: string;
  balance_payment_expires_at?: string;
  terms_snapshot?: { balance_deadline_hours?: number };
  approved_at?: string;
  approved_by?: string;
  approval_expires_at?: string;
  rejected_at?: string;
  rejection_reason?: string;
  assigned_driver_name?: string;
  assigned_driver_phone?: string;
  assigned_vehicle_plate?: string;
  assigned_vehicle_model?: string;
  payment_attempts?: PaymentAttempt[];
}
export interface PaymentAttempt {
  id: string;
  booking_id: string;
  midtrans_order_id: string;
  purpose: string;
  expected_amount: number;
  snap_token: string | null;
  snap_redirect_url: string | null;
  status: string;
  paid_amount: number;
  expires_at?: string | null;
  choice_locked_at?: string | null;
}
const columns =
  "id,booking_code,user_id,product_id,product_snapshot,service_date,start_time,num_units,num_passengers,contact_name,contact_phone,contact_email,pickup_address,payment_choice,total_amount,dp_amount,outstanding,amount_paid,status,created_at,notes,confirmation_deadline,balance_payment_expires_at,terms_snapshot,approved_at,approved_by,approval_expires_at,rejected_at,rejection_reason,assigned_driver_name,assigned_driver_phone,assigned_vehicle_plate,assigned_vehicle_model,payment_attempts(id,booking_id,midtrans_order_id,purpose,expected_amount,snap_token,snap_redirect_url,status,paid_amount,expires_at,choice_locked_at)";
export function mapBooking(b: StoredBooking): BookingRecord {
  const invoice = b.payment_attempts?.find((attempt) => attempt.status === "pending" &&
    (attempt.purpose === "dp" || attempt.purpose === "full"));
  const locked = invoice && (invoice.choice_locked_at || invoice.snap_token || invoice.snap_redirect_url);
  const paymentDeadline = invoice?.expires_at;
  return {
    id: b.booking_code,
    database_id: b.id,
    product_id: b.product_id,
    product_name:
      b.product_snapshot?.name ??
      b.product_snapshot?.product_name ??
      "Jeep Trooper",
    preferred_color: readFleetColors([b.product_snapshot?.preferred_color])[0],
    service_date: b.service_date,
    start_time: b.start_time,
    num_units: b.num_units,
    num_passengers: b.num_passengers,
    contact_name: b.contact_name,
    contact_phone: b.contact_phone,
    contact_email: b.contact_email,
    pickup_address: b.pickup_address,
    payment_choice: b.payment_choice,
    total_amount: b.total_amount,
    amount_to_pay: locked ? invoice.expected_amount : b.payment_choice === "dp" ? b.dp_amount : b.total_amount,
    dp_amount: b.dp_amount,
    initial_payment_deadline: paymentDeadline && (!b.approval_expires_at || Date.parse(paymentDeadline) < Date.parse(b.approval_expires_at))
      ? paymentDeadline : b.approval_expires_at,
    locked_initial_payment: locked ? { choice: invoice.purpose === "dp" ? "dp" : "full", amount: invoice.expected_amount } : undefined,
    remaining_amount: b.outstanding,
    amount_paid: b.amount_paid,
    payment_status:
      b.amount_paid >= b.total_amount
        ? "settlement"
        : b.amount_paid > 0
          ? "dp_paid"
          : "unpaid",
    booking_status: b.status,
    created_at: b.created_at,
    notes: b.notes,
    confirmation_deadline: b.confirmation_deadline,
    approved_at: b.approved_at,
    approval_expires_at: b.approval_expires_at,
    rejected_at: b.rejected_at,
    rejection_reason: b.rejection_reason,
    assigned_driver_name: b.assigned_driver_name || undefined,
    assigned_driver_phone: b.assigned_driver_phone || undefined,
    assigned_vehicle_plate: b.assigned_vehicle_plate || undefined,
    assigned_vehicle_model: b.assigned_vehicle_model || undefined,
    balance_deadline: b.balance_payment_expires_at ??
      (typeof b.terms_snapshot?.balance_deadline_hours === "number"
        ? new Date(
            Date.parse(`${b.service_date}T${b.start_time}+07:00`) -
              b.terms_snapshot.balance_deadline_hours * 3600000,
          ).toISOString()
        : undefined),
    payment_url:
      b.payment_attempts?.find(
        (a) => a.status === "pending" && a.snap_redirect_url && isMidtransCheckoutForMode(a.snap_redirect_url),
      )?.snap_redirect_url ?? undefined,
  };
}
export async function getBookingById(
  code: string,
): Promise<BookingRecord | null> {
  const user = await getAuthUser();
  if (!user) return null;
  const cleanCode = (code || "").trim().toUpperCase();
  const db = await createClient();
  let query = db.from("bookings").select(columns).eq("booking_code", cleanCode);
  if (!user.roles.includes("admin")) query = query.eq("user_id", user.id);
  const { data, error } = await query.maybeSingle();
  if (error) throw new Error("Pesanan belum dapat dimuat.");
  return data ? mapBooking(data as unknown as StoredBooking) : null;
}
export async function getAllBookings(): Promise<(BookingRecord & { account_email: string })[]> {
  const user = await getAuthUser();
  if (!user) return [];
  const db = await createClient();
  let query = db
    .from("bookings")
    .select(`${columns},account:profiles!bookings_user_id_fkey(email)`)
    .order("created_at", { ascending: false })
    .limit(100);
  if (!user.roles.includes("admin")) query = query.eq("user_id", user.id);
  const { data, error } = await query;
  if (error) throw new Error("Pesanan belum dapat dimuat.");
  const bookings = data as unknown as (StoredBooking & { account: { email: string } | null })[];
  return bookings.map((booking) => ({
    ...mapBooking(booking),
    account_email: booking.account?.email || booking.contact_email,
  }));
}
export async function preparePayment(
  booking: StoredBooking,
  attempt: PaymentAttempt,
) {
  if (attempt.expires_at && Date.parse(attempt.expires_at) <= Date.now())
    throw new RequestError("Tenggat tagihan sudah berakhir. Hubungi Admin.", 409);
  if (attempt.snap_redirect_url && attempt.snap_token) {
    if (!isMidtransCheckoutForMode(attempt.snap_redirect_url))
      throw new RequestError("Tagihan ini dibuat pada mode pembayaran lain. Hubungi Admin.", 409);
    return {
      token: attempt.snap_token,
      redirect_url: attempt.snap_redirect_url,
    };
  }
  if (attempt.paid_amount > 0) throw new RequestError("Tagihan ini sudah dibayar.", 409);
  const result = await createSnapTransaction({
    orderId: attempt.midtrans_order_id,
    bookingCode: booking.booking_code,
    grossAmount: attempt.expected_amount,
    expiresAt: attempt.expires_at,
    customerName: booking.contact_name,
    customerEmail: booking.contact_email,
    customerPhone: booking.contact_phone,
    items: [
      {
        id: booking.product_id,
        name: `${attempt.purpose === "dp" ? "DP" : "Sewa"} ${booking.product_snapshot?.name ?? "Trooper"}`,
        price: attempt.expected_amount,
        quantity: 1,
      },
    ],
  }).catch(() => {
    throw new RequestError(
      "Midtrans belum dapat membuka tagihan. Coba lagi atau hubungi admin.",
      502,
    );
  });
  const db = await createAdminClient();
  const { error } = await db
    .from("payment_attempts")
    .update({
      snap_token: result.token,
      snap_redirect_url: result.redirect_url,
    })
    .eq("id", attempt.id)
    .eq("status", "pending");
  if (error)
    throw new RequestError(
      "Tagihan belum dapat dibuka. Hubungi admin dengan kode pesanan.",
      502,
    );
  return result;
}

export async function getOwnBookings(): Promise<BookingRecord[]> {
  const user = await getAuthUser();
  if (!user) return [];
  const db = await createClient();
  const { data, error } = await db.from("bookings").select(columns).eq("user_id", user.id)
    .order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error("Pesanan belum dapat dimuat.");
  return (data as unknown as StoredBooking[]).map(mapBooking);
}

export async function getBookingHistory(
  id: string,
): Promise<{ new_status: string; reason: string; created_at: string }[]> {
  const user = await getAuthUser();
  if (!user) return [];
  const db = await createClient();
  const { data, error } = await db
    .from("booking_status_history")
    .select("new_status,reason,created_at")
    .eq("booking_id", id)
    .order("created_at", { ascending: false })
    .limit(30);
  if (error) throw new Error("Riwayat pesanan belum dapat dimuat.");
  return data ?? [];
}

type LedgerReceiptRow = {
  id: string; amount: number; created_at: string;
  attempt: { midtrans_order_id: string; purpose: string; status: string; snap_redirect_url: string | null } | null;
};

export async function getVerifiedBookingPayments(bookingId: string): Promise<VerifiedBookingPayment[]> {
  const db = await createClient();
  const { data, error } = await db.from("payment_ledger")
    .select("id,amount,created_at,attempt:payment_attempts(midtrans_order_id,purpose,status,snap_redirect_url)")
    .eq("booking_id", bookingId).eq("entry_type", "payment").eq("description", "Midtrans verified")
    .order("created_at", { ascending: true }).overrideTypes<LedgerReceiptRow[], { merge: false }>();
  if (error) throw new Error("Bukti pembayaran belum dapat dimuat.");
  return (data ?? []).flatMap(row => {
    const attempt = row.attempt;
    if (!attempt || !["captured", "settlement"].includes(attempt.status) || row.amount <= 0) return [];
    const { purpose } = attempt;
    if (purpose !== "dp" && purpose !== "balance" && purpose !== "full") return [];
    return [{ id: row.id, amount: row.amount, recordedAt: row.created_at, orderId: attempt.midtrans_order_id,
      purpose, environment: getMidtransCheckoutEnvironment(attempt.snap_redirect_url) }];
  });
}
