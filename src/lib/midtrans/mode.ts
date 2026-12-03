export function midtransIsLive(): boolean {
  return process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION === "true";
}

export type PaymentEnvironment = "production" | "sandbox" | "unknown";

export function getMidtransCheckoutEnvironment(value?: string | null): PaymentEnvironment {
  try {
    const url = new URL(value ?? "");
    if (url.username || url.password) return "unknown";
    if (url.origin === "https://app.sandbox.midtrans.com") return "sandbox";
    if (url.origin === "https://app.midtrans.com") return "production";
  } catch {
    // Legacy ledger rows may have no saved Snap checkout URL.
  }
  return "unknown";
}
