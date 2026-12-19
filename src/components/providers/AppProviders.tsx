"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { CartProvider } from "@/lib/cart/context";
import { CartDrawer } from "@/components/cart/CartDrawer";
import { LanguageSelector } from "@/components/common/LanguageSelector";

export function AppProviders({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <CartProvider>
      {children}
      <CartDrawer />
      {pathname === "/" && <LanguageSelector />}
    </CartProvider>
  );
}
