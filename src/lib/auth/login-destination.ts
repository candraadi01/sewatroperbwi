import { safeRedirectPath } from "@/lib/security/redirect";

export function loginPortal(path: string) {
  if (path === "/auth/owner-enroll") return "owner";
  if (/^\/admin(?:[/?#]|$)/.test(path)) return "admin";
  if (/^\/owner(?:[/?#]|$)/.test(path)) return "owner";
  return "buyer";
}

export function loginDestination(next: string | null, roles: readonly string[]) {
  const target = safeRedirectPath(next);
  if (target === "/auth/owner-enroll") return target;
  if (target !== "/") {
    const portal = loginPortal(target);
    if (portal === "admin" && !roles.includes("admin")) return "/akses-ditolak?portal=admin";
    if (portal === "owner" && !roles.includes("owner") && !roles.includes("admin")) return "/akses-ditolak?portal=owner";
    return target;
  }
  if (roles.includes("admin")) return "/admin";
  return roles.includes("owner") ? "/owner" : "/buyer";
}
