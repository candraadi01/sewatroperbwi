"use client";

import Link from "next/link";
import { Menu, type LucideIcon } from "lucide-react";
import { cn } from "@/components/ui";
import { useLanguage } from "@/lib/i18n/context";

type NavItem = { href: string; label: string; icon: LucideIcon };

export function PortalBottomNav({ items, isActive, menuId, menuOpen, toggleMenu, closeMenu }: {
  items: NavItem[];
  isActive: (href: string) => boolean;
  menuId: string;
  menuOpen: boolean;
  toggleMenu: () => void;
  closeMenu: () => void;
}) {
  const { t } = useLanguage();
  const itemClass = "flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-[10px] leading-tight focus-visible:outline-2 focus-visible:outline-offset-[-2px]";
  const activeClass = "font-bold text-[#2c6881] dark:text-[#8abbd0]";
  const inactiveClass = "text-[#53636d] dark:text-neutral-400";

  return (
    <nav
      aria-label="Navigasi cepat"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-[#e4ebef] bg-white/95 px-1.5 pt-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.06)] backdrop-blur-md md:hidden dark:border-neutral-800 dark:bg-neutral-900/95"
    >
      <div className="mx-auto grid max-w-md grid-cols-5">
        {items.map(({ href, label, icon: Icon }) => {
          const active = isActive(href);
          return (
            <Link key={href} href={href} onClick={closeMenu} aria-current={active ? "page" : undefined}
              className={cn(itemClass, active ? activeClass : inactiveClass)}>
              <span className={cn("rounded-lg p-1", active && "bg-[#e9f3f7] dark:bg-neutral-800")}>
                <Icon size={19} aria-hidden="true" />
              </span>
              {label}
            </Link>
          );
        })}
        <button type="button" onClick={toggleMenu} aria-expanded={menuOpen} aria-controls={menuId}
          className={cn(itemClass, menuOpen ? activeClass : inactiveClass)}>
          <span className={cn("rounded-lg p-1", menuOpen && "bg-[#e9f3f7] dark:bg-neutral-800")}>
            <Menu size={19} aria-hidden="true" />
          </span>
          {t("bottom_nav_lainnya", "Lainnya")}
        </button>
      </div>
    </nav>
  );
}
