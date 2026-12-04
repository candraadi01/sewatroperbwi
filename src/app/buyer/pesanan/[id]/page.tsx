import { redirect } from "next/navigation";
import { requireBuyer } from "@/lib/auth/helpers";

export default async function BuyerOrderDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await requireBuyer("/buyer/pesanan/" + encodeURIComponent(id));
  redirect("/pesanan/" + encodeURIComponent(id));
}
