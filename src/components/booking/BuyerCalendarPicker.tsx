"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useState, useRef, useEffect } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";

import type { DateScheduleItem } from "@/lib/services/schedule";

interface BuyerCalendarPickerProps {
  value: string; // YYYY-MM-DD
  onChange: (date: string) => void;
  month: string;
  onMonthChange: (month: string) => void;
  scheduleMap: Record<string, DateScheduleItem> | null | undefined;
  onRetry: () => void;
  minDate: string; // YYYY-MM-DD
  maxDate: string;
}

export function BuyerCalendarPicker({
  value,
  onChange,
  month,
  onMonthChange,
  scheduleMap,
  onRetry,
  minDate,
  maxDate,
}: BuyerCalendarPickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const firstDay = new Date(`${month}-01T00:00:00Z`);
  const viewYear = firstDay.getUTCFullYear();
  const viewMonth = firstDay.getUTCMonth();

  function toggleCalendar() {
    if (!isOpen) onMonthChange((value || minDate).slice(0, 7));
    setIsOpen(!isOpen);
  }

  // Click outside to close
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  const monthNames = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  const dayLabels = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

  function moveMonth(offset: number) {
    onMonthChange(new Date(Date.UTC(viewYear, viewMonth + offset, 1)).toISOString().slice(0, 7));
  }

  // Generate Calendar Days
  const lastDay = new Date(Date.UTC(viewYear, viewMonth + 1, 0));
  const startDayIdx = firstDay.getUTCDay();
  const daysInMonth = lastDay.getUTCDate();

  const cells = [];
  // Buffer hari bulan lalu
  for (let i = 0; i < startDayIdx; i++) {
    cells.push({ day: null, dateStr: "" });
  }
  // Hari-hari bulan ini
  for (let d = 1; d <= daysInMonth; d++) {
    const dd = String(d).padStart(2, "0");
    const dateStr = `${month}-${dd}`;
    cells.push({ day: d, dateStr });
  }

  // Format label tampilan di button input
  const displayFormatted = (() => {
    if (!value) return "Pilih Tanggal Trip";
    const d = new Date(value + "T00:00:00Z");
    if (isNaN(d.getTime())) return value;
    return d.toLocaleDateString("id-ID", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    });
  })();

  const currentSelectedSchedule = scheduleMap?.[value];
  const isCurrentClosed = currentSelectedSchedule ? !currentSelectedSchedule.isAvailable : false;

  return (
    <div className="relative w-full" ref={containerRef} onKeyDown={(event) => {
      if (isOpen && event.key === "Escape") {
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }}>
      {/* Tombol Input Trigger Kalender */}
      <button
        type="button"
        ref={triggerRef}
        aria-label={`Tanggal trip: ${displayFormatted}`}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        onClick={toggleCalendar}
        className={`w-full min-h-11 text-left text-base sm:text-sm font-semibold bg-[var(--raised)] hover:bg-[var(--raised)] focus:bg-[var(--surface)] border rounded-xl px-3 py-2.5 transition shadow-2xs flex items-center justify-between cursor-pointer ${
          isCurrentClosed
            ? "border-rose-700/80 bg-[#302125] text-rose-300"
            : isOpen
            ? "border-[var(--gold)] ring-2 ring-[#f4bd4255] bg-[var(--surface)] text-[color:var(--ink)]"
            : "border-[var(--line)] text-[color:var(--ink)]"
        }`}
      >
        <span className="flex items-center gap-2 truncate">
          <CalendarIcon size={14} className="text-[color:var(--gold)] shrink-0" />
          <span className="font-extrabold truncate">{displayFormatted}</span>
        </span>
        <span className="text-[11px] font-bold text-[color:var(--gold)] shrink-0 ml-1">
          <LocalizedText text={isOpen ? "Tutup ✕" : "Ubah ▾"} />
        </span>
      </button>

      {/* Popover Kalender Kustom Interaktif */}
      {isOpen && (
        <div role="dialog" aria-label="Kalender trip" className="absolute top-full left-0 right-0 sm:right-auto sm:w-80 sm:max-w-[calc(100vw-3rem)] mt-1.5 z-50 bg-[var(--surface)] rounded-2xl border border-[var(--line)] shadow-2xl p-3.5 space-y-3 animate-fadeIn">
          {/* Header Navigasi Bulan */}
          <div className="flex items-center justify-between pb-2 border-b border-[var(--line)]">
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              disabled={month <= minDate.slice(0, 7)}
              className="size-11 rounded-lg hover:bg-[var(--raised)] text-[color:var(--mist)] flex items-center justify-center transition cursor-pointer disabled:opacity-35"
              title="Bulan Sebelumnya"
            >
              <ChevronLeft size={16} />
            </button>
            <span className="text-xs font-black text-[color:var(--ink)]">
              {monthNames[viewMonth]} {viewYear}
            </span>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              disabled={month >= maxDate.slice(0, 7)}
              className="size-11 rounded-lg hover:bg-[var(--raised)] text-[color:var(--mist)] flex items-center justify-center transition cursor-pointer disabled:opacity-35"
              title="Bulan Berikutnya"
            >
              <ChevronRight size={16} />
            </button>
          </div>
          {scheduleMap === undefined && <p role="status" className="text-center text-xs text-[color:var(--mist)]"><LocalizedText text={"Memuat jadwal…"} /></p>}
          {scheduleMap === null && (
            <p role="status" className="text-center text-xs text-[color:var(--mist)]">
              <LocalizedText text={"Jadwal gagal dimuat."} />{" "}<button type="button" onClick={onRetry} className="font-semibold underline"><LocalizedText text={"Coba lagi"} /></button>
            </p>
          )}

          {/* Grid Label Hari */}
          <div className="grid grid-cols-7 gap-1 text-center">
            {dayLabels.map((lbl, idx) => (
              <span
                key={lbl}
                className={`text-[10.5px] font-extrabold ${
                  idx === 0 ? "text-rose-300" : "text-[color:var(--mist)]"
                }`}
              >
                {lbl}
              </span>
            ))}
          </div>

          {/* Grid Kotak Tanggal */}
          <div className="grid grid-cols-7 gap-1">
            {cells.map((cell, idx) => {
              if (!cell.day) {
                return <div key={`empty-${idx}`} className="min-h-11" />;
              }

              const isOutsideRange = cell.dateStr < minDate || cell.dateStr > maxDate;
              const isSelected = cell.dateStr === value;
              const sched = scheduleMap?.[cell.dateStr];
              const isClosed = sched ? !sched.isAvailable : false;
              const isDisabled = isOutsideRange || !sched?.isAvailable;

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  disabled={isDisabled}
                  onClick={() => {
                    onChange(cell.dateStr);
                    setIsOpen(false);
                    triggerRef.current?.focus();
                  }}
                  title={
                    isOutsideRange
                      ? "Di luar periode pemesanan"
                      : isClosed
                      ? `Jadwal Ditutup (${sched?.reason || "Tidak tersedia"})`
                      : sched?.isAvailable ? "Dapat dipilih" : undefined
                  }
                  className={`min-h-11 w-full rounded-xl text-xs font-bold flex flex-col items-center justify-center relative transition cursor-pointer ${
                    isSelected && !isDisabled
                      ? "bg-[var(--gold)] text-[color:var(--on-gold)] shadow-xs font-black scale-105 z-10"
                      : isOutsideRange || !sched
                      ? "text-slate-500 opacity-60 cursor-not-allowed"
                      : isClosed
                      ? "bg-[#3b2227] border border-rose-700/80 text-rose-400 line-through cursor-not-allowed"
                      : "text-[color:var(--ink)] hover:bg-[#15342b] hover:text-emerald-300 hover:border hover:border-emerald-700"
                  }`}
                >
                  <span className="leading-tight">{cell.day}</span>
                  {/* Indikator Titik Ketersediaan di Kalender */}
                  {!isOutsideRange && sched && (
                    <span
                      className={`w-1 h-1 rounded-full ${
                        isSelected && !isClosed
                          ? "bg-[var(--surface)]"
                          : isClosed
                          ? "bg-rose-500"
                          : "bg-emerald-500"
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* Legenda Keterangan Status di Bawah Kalender */}
          <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-[10px] font-bold px-1">
            <span className="flex items-center gap-1.5 text-emerald-700">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <LocalizedText text={"Dapat dipilih"} />
            </span>
            <span className="flex items-center gap-1.5 text-rose-700">
              <span className="w-2 h-2 rounded-full bg-rose-500" />
              <LocalizedText text={"Tutup"} />
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

