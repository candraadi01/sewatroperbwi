import type { FleetColor } from "@/lib/fleet-color-options";
import type { PricingQuote } from "@/types/database";

export type CheckoutQuote = PricingQuote & { product_slug?: string; preferredColor?: FleetColor };

const quoteKey = "pending_booking_quote";
const storageNames = ["sessionStorage", "localStorage"] as const;

export function saveCheckoutQuote(quote: CheckoutQuote) {
  const value = JSON.stringify(quote);
  let saved = false;
  for (const storageName of storageNames) {
    try {
      window[storageName].setItem(quoteKey, value);
      saved = true;
    } catch { /* Continue with whichever browser storage is available. */ }
  }
  return saved;
}

export function loadCheckoutQuote({ quoteId, productId }: { quoteId?: string; productId?: string }) {
  for (const storageName of storageNames) {
    try {
      const quote: CheckoutQuote | null = JSON.parse(window[storageName].getItem(quoteKey) ?? "null");
      if (quote?.product_id && (!quoteId || quote.quote_id === quoteId) && (!productId || quote.product_id === productId)) return quote;
    } catch { /* A stale or unavailable copy should not prevent restoring the other. */ }
  }
  return null;
}

export function clearCheckoutQuote(quoteId: string) {
  for (const storageName of storageNames) {
    try {
      const storage = window[storageName];
      const quote: CheckoutQuote | null = JSON.parse(storage.getItem(quoteKey) ?? "null");
      if (quote?.quote_id === quoteId) storage.removeItem(quoteKey);
    } catch { /* Another tab can keep its draft. */ }
  }
}
