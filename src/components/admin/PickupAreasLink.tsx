import Link from "next/link";
import { MapPin } from "lucide-react";

export function PickupAreasLink({ productId }: { productId: string }) {
  return (
    <Link href={`/admin/penjemputan?productId=${encodeURIComponent(productId)}`}
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-[#b8d5e2] bg-[#edf6f9] px-3 text-sm font-semibold text-[#255b70] hover:bg-[#dceef4] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2c6881] dark:border-slate-600 dark:bg-slate-800 dark:text-sky-100">
      <MapPin size={16} aria-hidden="true" /> Kelola area jemput &amp; tarif
    </Link>
  );
}
