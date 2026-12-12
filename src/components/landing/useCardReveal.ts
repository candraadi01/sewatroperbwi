"use client";

import { useEffect, useRef } from "react";

export function useCardReveal<T extends HTMLElement>(enabled = true) {
  const list = useRef<T>(null);

  useEffect(() => {
    if (!enabled || !list.current || !("IntersectionObserver" in window) ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const observer = new IntersectionObserver((entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        target.setAttribute("data-revealed", "");
        observer.unobserve(target);
      }
    }, { threshold: .18 });
    Array.from(list.current.children).forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [enabled]);

  return list;
}
