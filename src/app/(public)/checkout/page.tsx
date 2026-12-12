import { redirect } from "next/navigation";

export default async function CheckoutRedirect({ searchParams }: { searchParams: Promise<{ quote_id?: string }> }) {
  const { quote_id } = await searchParams;
  redirect(typeof quote_id === "string" ? "/buyer/checkout?quote_id=" + encodeURIComponent(quote_id) : "/buyer/checkout");
}
