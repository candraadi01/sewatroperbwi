import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { requireOwner } from "@/lib/auth/helpers";
import { createClient } from "@/lib/supabase/server";
import { formatIDR } from "@/lib/utils/currency";
import { bookingStatus } from "@/lib/utils/booking-status";

type Trip = { booking_code: string; service_date: string; status: string; vehicle_name: string; owner_base_price: number };

export default async function OwnerTripsPage() {
  await requireOwner("/owner/transaksi");
  const db = await createClient();
  const { data, error } = await db.rpc("get_my_fleet_trips");
  const trips = Array.isArray(data) ? data as Trip[] : [];
  return <section className="mx-auto max-w-4xl space-y-4">
    <h1 className="heading-1"><LocalizedText text={"Riwayat booking armada"} /></h1>
    {error ? <p role="alert"><LocalizedText text={"Riwayat belum dapat dimuat."} /></p> : trips.length ? (
      <ul className="divide-y rounded-2xl border border-slate-300">
        {trips.map((trip, index) => <li key={trip.booking_code + "-" + index} className="flex flex-wrap items-center justify-between gap-2 p-4">
          <div className="min-w-0"><strong>{trip.vehicle_name}</strong>
            <p className="break-all text-xs">{trip.booking_code} · {trip.service_date}</p></div>
          <div className="text-sm">
            <p>{bookingStatus[trip.status] ?? trip.status}</p>
            <p><LocalizedText text={"Tarif Owner"} />{" "}{formatIDR(trip.owner_base_price)}</p>
          </div>
        </li>)}
      </ul>
    ) : <p className="rounded-xl border p-4"><LocalizedText text={"Belum ada kendaraan yang dikaitkan ke booking."} /></p>}
  </section>;
}
