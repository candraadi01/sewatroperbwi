"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#327691] hover:bg-[#2c6881] text-white text-xs sm:text-sm font-bold shadow-xs transition cursor-pointer"
    >
      <Printer size={16} />
      <span><LocalizedText text={"Cetak / Unduh PDF"} /></span>
    </button>
  );
}
