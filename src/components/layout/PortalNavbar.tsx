/* eslint-disable @next/next/no-img-element */
"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { LogOut, UserRound } from "lucide-react";
import { PortalNotification } from "./PortalNotification";
import { useLanguage } from "@/lib/i18n/context";
import { createClient } from "@/lib/supabase/client";

interface PortalNavbarUser {
  id?: string;
  fullName?: string;
  email?: string;
  roles?: string[];
  avatarUrl?: string;
}

interface PortalNavbarProps {
  user: PortalNavbarUser;
  portalType: "admin" | "owner" | "buyer";
  badgeLabel?: string;
}

export function PortalNavbar({ user, portalType }: PortalNavbarProps) {
  const router = useRouter();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const avatarButton = useRef<HTMLButtonElement>(null);
  const { t } = useLanguage();

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    setDropdownOpen(false);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
    } catch (err) {
      console.error("[portal signout client error]", err);
    }
    try {
      await fetch("/auth/signout", { method: "POST" });
    } catch (err) {
      console.error("[portal signout server error]", err);
    }
    router.push("/");
    router.refresh();
  };

  const homeHref = portalType === "admin" ? "/admin" : portalType === "owner" ? "/owner" : "/buyer";

  return (
    <header className="sticky top-0 z-40 w-full bg-white dark:bg-neutral-900 border-b border-[#e4ebef] dark:border-neutral-800 shadow-2xs select-none">
      <div className="w-full px-3.5 sm:px-5 lg:px-6 h-12 sm:h-13 flex items-center justify-between">
        {/* SISI KIRI: Logo Jeep Trooper + Nama Brand (Ramping & Proporsional Persis Foto 2) */}
        <Link href={homeHref} className="flex items-center gap-2 sm:gap-2.5 group min-w-0">
          <svg
            aria-hidden="true"
            viewBox="0 0 74 43"
            className="w-8 sm:w-9 h-auto text-[#d99b26] dark:text-[#f4bd42] shrink-0 group-hover:scale-105 transition-transform"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M3 29h4l2-6 15-3 6-12h27l7 4 3 15 4 2v6h-9m-15 0H23m-14 0H3v-6Z" />
            <path d="M27 20 33 11h21l6 4 2 6H27Zm18-9v10m10-10 2 10M10 26l13-2m1-4 1 9m6-5h31M65 25l2 2m-37-19 1-3h24l3 3M5 31h6m52 1h8" />
            <path d="M29 26h11m5 0h11M34 29v3m10-5v6m18-11v5" />
            <circle cx="16" cy="34" r="7" />
            <circle cx="16" cy="34" r="3.5" />
            <circle cx="55" cy="34" r="7" />
            <circle cx="55" cy="34" r="3.5" />
          </svg>
          <span className="font-bold text-xs sm:text-sm tracking-tight text-[#263b46] dark:text-neutral-100 truncate">
            <LocalizedText text={"Sewa Trooper Banyuwangi"} />
          </span>
        </Link>

        {/* SISI KANAN: Lonceng Notifikasi + Avatar Bulat Profil Akun (Persis Foto 2) */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
          {/* Functional Notification Bell (Minimalis & Ringkas) */}
          {user.id && <PortalNotification key={user.id + portalType} role={portalType} userId={user.id} />}

          {/* User Profile Avatar Circle (Foto 2: Bulat Biru [P] / [A] 30px) */}
          <div className="relative" ref={userMenuRef} onKeyDown={(event) => {
            if (event.key === "Escape" && dropdownOpen) {
              setDropdownOpen(false);
              avatarButton.current?.focus();
            }
          }}>
            <button
              ref={avatarButton}
              type="button"
              onClick={() => setDropdownOpen((open) => !open)}
              className="grid size-11 place-items-center rounded-full hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-[#327691] dark:hover:bg-neutral-800"
              aria-label="Menu akun"
              aria-expanded={dropdownOpen}
              aria-controls={dropdownOpen ? "portal-account-menu" : undefined}
            >
              {user.avatarUrl ? (
                <img
                  src={user.avatarUrl}
                  alt={user.fullName || "Avatar"}
                  className="rounded-full object-cover shrink-0 border border-slate-200 dark:border-neutral-700 block"
                  style={{ width: "30px", height: "30px", minWidth: "30px", minHeight: "30px", aspectRatio: "1 / 1" }}
                />
              ) : (
                <div
                  className="rounded-full bg-[#0284c7] text-white flex items-center justify-center text-xs sm:text-sm font-bold shrink-0 shadow-xs"
                  style={{ width: "30px", height: "30px", minWidth: "30px", minHeight: "30px", aspectRatio: "1 / 1" }}
                >
                  {user.fullName?.[0]?.toUpperCase() || user.email?.[0]?.toUpperCase() || "A"}
                </div>
              )}
            </button>

            {/* User Dropdown Menu */}
            {dropdownOpen && (
              <div id="portal-account-menu" className="absolute right-0 top-full z-50 mt-1 w-44 rounded-xl border border-slate-200 bg-white p-1.5 text-sm shadow-xl dark:border-neutral-700 dark:bg-neutral-900">
                  <Link
                    href={`${homeHref}/profil`}
                    onClick={() => setDropdownOpen(false)}
                    className="flex min-h-11 items-center gap-2.5 rounded-lg px-3 font-semibold text-[#263b46] hover:bg-[#e9f3f7] dark:text-neutral-100 dark:hover:bg-neutral-800"
                  >
                    <UserRound size={17} aria-hidden="true" />
                    <span>{t("bottom_nav_profil", "Profil")}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="flex min-h-11 w-full items-center gap-2.5 rounded-lg px-3 text-left font-semibold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/40"
                  >
                    <LogOut size={17} aria-hidden="true" />
                    <span>{t("buyer_menu_keluar", "Keluar Akun")}</span>
                  </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
