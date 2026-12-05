"use client";

import { useEffect } from "react";

const counted = new Set<string>();

export function ArticleView({ id }: { id: string }) {
  useEffect(() => {
    function count() {
      if (document.visibilityState !== "visible" || counted.has(id)) return;
      const key = "article-view:" + id;
      try {
        if (sessionStorage.getItem(key)) return;
      } catch {
        // The in-memory set still prevents duplicate sends if storage is blocked.
      }
      counted.add(id);
      void fetch("/api/artikel/tayangan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
        keepalive: true,
      }).then((response) => {
        if (!response.ok) {
          counted.delete(id);
          return;
        }
        try { sessionStorage.setItem(key, "1"); } catch { /* Storage is optional. */ }
      }).catch(() => counted.delete(id));
    }
    count();
    document.addEventListener("visibilitychange", count);
    return () => document.removeEventListener("visibilitychange", count);
  }, [id]);

  return null;
}
