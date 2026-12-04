import type { PaymentEnvironment } from "@/lib/midtrans/mode";

export type VerifiedBookingPayment = {
  id: string; amount: number; recordedAt: string; orderId: string;
  purpose: "dp" | "full" | "balance"; environment: PaymentEnvironment;
};

export function canIssueTripTicket(status: string) {
  return ["confirmed", "in_progress", "completed"].includes(status);
}

export function summarizeVerifiedPayments(total: number, payments: VerifiedBookingPayment[]) {
  const received = payments.reduce((sum, payment) => sum + payment.amount, 0);
  return { received, remaining: Math.max(0, total - received), sandbox: payments.some(payment => payment.environment === "sandbox") };
}
