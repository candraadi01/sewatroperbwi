import { LocalizedText } from "@/lib/i18n/LocalizedText";
import Link from "next/link";
import { TourOperations } from "@/components/admin/TourOperations";
import { ResourcePage } from "@/components/admin/ResourcePage";
export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ page?: string; status?: string; owner?: string }> }) {
  const { page: requested, status, owner } = await searchParams;
  const page = Number(requested);
  const showUnpublished = status === "nonaktif";
  return (
    <TourOperations active="katalog">
      <nav aria-label="Status katalog" className="flex gap-2 text-sm">
        <Link href="/admin/produk" aria-current={!showUnpublished ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-lg border px-3 aria-[current=page]:border-[#327691] aria-[current=page]:font-bold">
          <LocalizedText text={"Tayang"} />
        </Link>
        <Link href="/admin/produk?status=nonaktif" aria-current={showUnpublished ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-lg border px-3 aria-[current=page]:border-[#327691] aria-[current=page]:font-bold">
          Draf &amp; nonaktif
        </Link>
      </nav>
      <ResourcePage name="produk" owner={owner} showUnpublished={showUnpublished} page={Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1000) : 1} />
    </TourOperations>
  );
}
