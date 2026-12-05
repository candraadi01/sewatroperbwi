import { TourOperations } from "@/components/admin/TourOperations";
import { ResourcePage } from "@/components/admin/ResourcePage";
export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { page: requested } = await searchParams;
  const page = Number(requested);
  return <TourOperations active="katalog"><ResourcePage name="produk" page={Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1000) : 1} /></TourOperations>;
}
