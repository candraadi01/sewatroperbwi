import type { BookingRecord } from "@/lib/services/booking";

type Order = Pick<BookingRecord, "booking_status" | "amount_paid" | "remaining_amount" | "initial_payment_deadline" | "balance_deadline">;

export function getBookingPaymentState(order: Order, requestedAt: number) {
  const hasInitialInvoice = order.amount_paid === 0 && order.remaining_amount > 0 &&
    ["approved", "pending_payment"].includes(order.booking_status);
  const initialExpired = hasInitialInvoice && !!order.initial_payment_deadline &&
    Date.parse(order.initial_payment_deadline) <= requestedAt;
  const hasBalance = order.amount_paid > 0 && order.remaining_amount > 0 &&
    ["payment_received", "confirmed", "in_progress", "completed"].includes(order.booking_status);
  const balanceExpired = hasBalance && !!order.balance_deadline && Date.parse(order.balance_deadline) <= requestedAt;

  return {
    initialExpired,
    canPayInitial: hasInitialInvoice && !initialExpired,
    hasBalance,
    balanceExpired,
    canPayBalance: hasBalance && !balanceExpired,
  };
}
