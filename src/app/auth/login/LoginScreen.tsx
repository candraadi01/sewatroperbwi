import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { Suspense } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { TrooperBrand } from "@/components/layout/TrooperBrand";
import { LoginForm } from "./LoginForm";
import { getAuthUser } from "@/lib/auth/helpers";
import { loginDestination } from "@/lib/auth/login-destination";
import { safeRedirectPath } from "@/lib/security/redirect";

export async function LoginScreen({ admin = false, searchParams }: {
  admin?: boolean;
  searchParams?: Promise<{ redirectTo?: string; error?: string }>;
}) {
  const { redirectTo, error } = (await searchParams) ?? {};
  const destination = safeRedirectPath(typeof redirectTo === "string" ? redirectTo : null);
  if (!admin && !error && /^\/(?:buyer|owner|admin|akun|pesanan|checkout)(?:[/?#]|$)/.test(destination)) {
    const user = await getAuthUser();
    if (user) redirect(loginDestination(destination, user.roles));
  }

  const devHost = process.env.NODE_ENV === "development" ? (await headers()).get("host") ?? "" : "";
  const testAccounts = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i.test(devHost)
    ? (["Admin", "Owner", "Buyer"] as const).flatMap((label) => {
        const prefix = "DEV_TEST_" + label.toUpperCase();
        const email = process.env[prefix + "_EMAIL"]?.trim();
        const password = process.env[prefix + "_PASSWORD"];
        return email && password ? [{ label, email, password }] : [];
      })
    : [];

  return (
    <main className="grid min-h-svh bg-[#f6f6f3] text-[#192127] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <aside className="relative isolate min-h-24 overflow-hidden bg-[#172026] px-5 py-5 text-white sm:px-9 lg:sticky lg:top-0 lg:grid lg:h-svh lg:grid-rows-[auto_1fr] lg:self-start lg:px-[clamp(2rem,4vw,4rem)] lg:py-[clamp(1.5rem,5vh,3.75rem)]">
        <div aria-hidden="true" className="absolute inset-0 -z-20 bg-[url('/images/landing/cinematic-banyuwangi.webp')] bg-cover bg-center" />
        <div aria-hidden="true" className="absolute inset-0 -z-10 bg-linear-to-r from-[#10171e]/95 via-[#10171e]/70 to-[#10171e]/30" />
        <Link href="/" aria-label="Sewa Trooper Banyuwangi" className="w-fit"><TrooperBrand /></Link>
        <div className="hidden max-w-lg self-center pb-[6vh] lg:block">
          <p className="text-[clamp(2rem,4vw,4rem)] leading-[1.05] font-extrabold tracking-tight text-balance">
            <LocalizedText text={"Jelajahi Banyuwangi dengan"} />{" "}<span className="text-[#f6ca63]"><LocalizedText text={"Jeep Trooper."} /></span>
          </p>
        </div>
      </aside>
      <div className="flex justify-center px-5 py-7 sm:px-9 sm:py-12 lg:items-center">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-5 inline-flex min-h-9 items-center gap-2 text-sm font-semibold text-[#805211] hover:underline">
            <ArrowLeft size={16} aria-hidden="true" />{" "}<LocalizedText text={"Kembali ke beranda"} />
          </Link>
          <div className="rounded-2xl border border-[#dedfda] bg-white p-5 shadow-sm sm:p-8">
            <Suspense fallback={<p role="status"><LocalizedText text={"Memuat formulir…"} /></p>}>
              <LoginForm admin={admin} testAccounts={testAccounts} />
            </Suspense>
          </div>
        </div>
      </div>
    </main>
  );
}
