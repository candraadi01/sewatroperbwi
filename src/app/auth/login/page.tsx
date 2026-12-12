import { Suspense } from "react";
import { headers } from "next/headers";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TrooperBrand } from "@/components/layout/TrooperBrand";
import { LoginForm } from "./LoginForm";

export default async function LoginPage() {
  const devHost = process.env.NODE_ENV === "development" ? (await headers()).get("host") ?? "" : "";
  const testAccounts = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(devHost)
    ? (["Admin", "Owner", "Buyer"] as const).flatMap((label) => {
        const prefix = "DEV_TEST_" + label.toUpperCase();
        const email = process.env[prefix + "_EMAIL"]?.trim();
        const password = process.env[prefix + "_PASSWORD"];
        return email && password ? [{ label, email, password }] : [];
      })
    : [];
  const hostedDemo = process.env.HOSTED_DEMO_LOGIN === "true";
  const hostedDemoEmails = hostedDemo ? {
    Admin: process.env.HOSTED_DEMO_ADMIN_EMAIL?.trim(),
    Owner: process.env.HOSTED_DEMO_OWNER_EMAIL?.trim(),
    Buyer: process.env.HOSTED_DEMO_BUYER_EMAIL?.trim(),
  } : undefined;

  return (
    <main className="grid min-h-svh bg-[#f6f6f3] text-[#192127] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="relative isolate min-h-24 overflow-hidden bg-[#172026] px-5 py-5 text-white sm:px-9 lg:sticky lg:top-0 lg:grid lg:h-svh lg:grid-rows-[auto_1fr] lg:self-start lg:px-[clamp(2rem,4vw,4rem)] lg:py-[clamp(1.5rem,5vh,3.75rem)]">
        <div aria-hidden="true" className="absolute inset-0 -z-20 bg-[url('/images/landing/cinematic-banyuwangi.webp')] bg-cover bg-center" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-[#10171e]/95 via-[#10171e]/70 to-[#10171e]/30" />
        <Link href="/" aria-label="Sewa Trooper Banyuwangi" className="w-fit"><TrooperBrand /></Link>
        <div className="hidden max-w-lg self-center pb-[6vh] lg:block">
          <p className="text-[clamp(2rem,4vw,4.5rem)] leading-[1.05] font-extrabold tracking-tight text-balance">
            Jelajahi Banyuwangi dengan <span className="text-[#f6ca63]">Jeep Trooper.</span>
          </p>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-white/85 xl:text-base">
            Dari Kawah Ijen hingga Savana Baluran, pilih rute dan rencanakan perjalanan bersama driver lokal.
          </p>
        </div>
      </aside>
      <div className="flex justify-center px-5 py-7 sm:px-9 sm:py-12 lg:items-center">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-5 inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-[#805211] hover:underline">
            <ArrowLeft size={16} aria-hidden="true" /> Kembali ke beranda
          </Link>
          <div className="rounded-2xl border border-[#dedfda] bg-white p-5 shadow-sm sm:p-8">
            <h1 className="text-3xl font-extrabold tracking-tight">Masuk</h1>
            <p className="mb-6 mt-2 text-sm leading-relaxed text-[#53606a]">Akses akun untuk mengelola atau melanjutkan pesanan Jeep Trooper Anda.</p>
            <Suspense fallback={<p role="status">Memuat formulir?</p>}>
              <LoginForm testAccounts={testAccounts} hostedDemo={hostedDemo} hostedDemoEmails={hostedDemoEmails} />
            </Suspense>
          </div>
        </div>
      </div>
    </main>
  );
}
