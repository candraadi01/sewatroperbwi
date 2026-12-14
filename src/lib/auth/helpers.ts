import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import { cache } from "react";
import type { User } from "@supabase/supabase-js";

export type UserRole = "buyer" | "admin" | "owner";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  roles: UserRole[];
  phone?: string;
}

/**
 * Ambil user yang terverifikasi dari server.
 * Returns null jika tidak terautentikasi atau jika Supabase belum dikonfigurasi.
 */
export const getAuthUser = cache(async (): Promise<AuthUser | null> => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (
    !supabaseUrl ||
    !supabaseAnonKey ||
    supabaseUrl.includes("your-project") ||
    supabaseUrl.includes("placeholder")
  ) {
    return null;
  }

  try {
    const supabase = await createClient();

    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return null;
    }

    return await readAuthUser(supabase, user);
  } catch (e) {
    console.warn("[getAuthUser] Error checking user:", e);
    return null;
  }
});

export async function readAuthUser(supabase: Awaited<ReturnType<typeof createClient>>, user: User): Promise<AuthUser | null> {
  const [profileResult, rolesResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email, avatar_url, phone, account_status")
      .eq("id", user.id)
      .single(),
    supabase.from("user_roles").select("role").eq("user_id", user.id),
  ]);

  const profile = profileResult.data;
  if (profileResult.error || rolesResult.error || profile?.account_status !== "active") return null;

  return {
    id: user.id,
    email: user.email ?? "",
    fullName: profile.full_name ?? "",
    avatarUrl: profile.avatar_url ?? "",
    roles: (rolesResult.data ?? []).map((r) => r.role as UserRole),
    phone: profile.phone ?? user.user_metadata?.phone ?? "",
  };
}

/**
 * Server guard untuk route admin.
 * Redirect ke /login jika bukan admin.
 */
export async function requireAdmin(): Promise<AuthUser> {
  const user = await getAuthUser();

  if (!user || !user.roles.includes("admin")) {
    if (user) redirect("/akses-ditolak?portal=admin");
    redirect("/auth/admin");
  }

  return user;
}

export async function requireBuyer(returnTo = "/buyer/pesanan") {
  const user = await getAuthUser();
  if (!user) redirect(`/auth/login?redirectTo=${encodeURIComponent(returnTo)}`);
  return user;
}

/**
 * Server guard untuk route owner / pemilik armada.
 * Mengizinkan user dengan role 'owner' atau 'admin'.
 */
export async function requireOwner(returnTo = "/owner"): Promise<AuthUser> {
  const user = await getAuthUser();
  if (!user || (!user.roles.includes("owner") && !user.roles.includes("admin"))) {
    if (user) redirect("/akses-ditolak?portal=owner");
    redirect(`/auth/login?redirectTo=${encodeURIComponent(returnTo)}`);
  }
  return user;
}

/**
 * Cek apakah user memiliki role tertentu.
 */
export function hasRole(user: AuthUser | null, role: UserRole): boolean {
  if (!user) return false;
  return user.roles.includes(role);
}
