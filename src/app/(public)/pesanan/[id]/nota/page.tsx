import { notFound } from "next/navigation";
import { requireBuyer } from "@/lib/auth/helpers";
import { getBookingById, getVerifiedBookingPayments } from "@/lib/services/booking";
import { canIssueTripTicket } from "@/lib/booking-documents";
import { PaymentReceiptView } from "@/components/booking/PaymentReceiptView";

export const metadata = {
  title: "Kwitansi Pembayaran Resmi | Sewa Trooper Banyuwangi",
  description: "Kwitansi dan bukti pembayaran resmi sewa Jeep Trooper Banyuwangi.",
};

export default async function PublicNotaPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  await requireBuyer(`/pesanan/${encodeURIComponent(id)}/nota`);
  const booking = await getBookingById(id);

  if (!booking) {
    notFound();
  }

  const payments = await getVerifiedBookingPayments(booking.database_id);

  return (
    <PaymentReceiptView
      booking={booking}
      payments={payments}
      backUrl={`/pesanan/${booking.id}`}
      ticketUrl={canIssueTripTicket(booking.booking_status) ? "/buyer/pesanan/" + booking.id + "/tiket" : undefined}
    />
  );
}

