"use client";

import { useLanguage } from "@/lib/i18n/context";
import { interfacePhrase } from "@/lib/i18n/interface-phrases";
import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useState, useRef, useEffect } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import styles from "./cinematic.module.css";
import type { DateScheduleItem } from "@/lib/services/schedule";
import { getBookingDates, getBookingMonthRange } from "@/lib/utils/date";

interface HeroDatePickerProps {
  value: string; // YYYY-MM-DD
  onChange: (date: string) => void;
  schedules: DateScheduleItem[];
  lookup?: { destination: string; passengers: string };
}

export function HeroDatePicker({
  value,
  onChange,
  schedules,
  lookup,
}: HeroDatePickerProps) {
  const { language } = useLanguage();
  const phrase = (text: string) => interfacePhrase(text, language) ?? text;
  const [isOpen, setIsOpen] = useState(false);
  const [placement, setPlacement] = useState<{ below: boolean; maxHeight: number }>();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Parse tanggal saat ini atau tanggal terpilih untuk bulan kalender
  const { today: todayStr, maxDate } = getBookingDates(0);
  const initialDate = new Date(value >= todayStr && value <= maxDate ? value : todayStr);
  const [viewYear, setViewYear] = useState(() => initialDate.getUTCFullYear());
  const [viewMonth, setViewMonth] = useState(() => initialDate.getUTCMonth());
  const month = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}`;
  const { start, end } = getBookingMonthRange(month, todayStr, maxDate);
  const lookupQuery = lookup && new URLSearchParams({
    catalog: "1",
    start,
    end,
    destinasi: lookup.destination,
    peserta: lookup.passengers,
  }).toString();
  const [loaded, setLoaded] = useState<{ query: string; days: { service_date: string; needs_confirmation: boolean }[] | null }>();
  useEffect(() => {
    if (!isOpen || !lookupQuery) return;
    const request = new AbortController();
    fetch("/api/schedule/availability?" + lookupQuery, { signal: request.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Jadwal belum dapat dimuat");
        const { data } = await response.json();
        if (!Array.isArray(data)) throw new Error("Jadwal belum dapat dimuat");
        if (!request.signal.aborted) setLoaded({ query: lookupQuery, days: data });
      })
      .catch(() => { if (!request.signal.aborted) setLoaded({ query: lookupQuery, days: null }); });
    return () => request.abort();
  }, [isOpen, lookupQuery]);
  const activeDays = lookupQuery && loaded?.query === lookupQuery ? loaded.days : undefined;
  const openDates = new Map(activeDays?.map((day) => [day.service_date, day]));
  const loadingSchedule = Boolean(lookupQuery && activeDays === undefined);

  function toggleCalendar() {
    const container = containerRef.current;
    if (!isOpen && container) {
      const anchor = getComputedStyle(container).position === "static" ? container.closest("form") ?? container : container;
      const bounds = anchor.getBoundingClientRect();
      const headerBottom = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      const above = bounds.top - Math.max(0, headerBottom);
      const below = window.innerHeight - bounds.bottom;
      const opensBelow = above < 400 && below > above;
      setPlacement({ below: opensBelow, maxHeight: Math.floor(Math.max(100, (opensBelow ? below : above) - 12)) });
    }
    setIsOpen(!isOpen);
  }

  // Tutup dropdown saat klik di luar
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Map ketersediaan berdasarkan tanggal
  const scheduleMap = new Map<string, DateScheduleItem>();
  schedules.forEach((item) => {
    scheduleMap.set(item.date, item);
  });

  const monthNames = language !== "id" ? Array.from({length:12},(_,month)=>new Intl.DateTimeFormat(language,{month:"long",timeZone:"UTC"}).format(new Date(Date.UTC(2026,month,1)))) : [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];

  // Hari dimulai dari Sunday (Su) sesuai foto 1
  const dayLabels = language === "id" ? ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"] : Array.from({length:7},(_,day)=>new Intl.DateTimeFormat(language,{weekday:"short",timeZone:"UTC"}).format(new Date(Date.UTC(2026,0,4+day))));

  // Navigasi Bulan
  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear(viewYear - 1);
    } else {
      setViewMonth(viewMonth - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear(viewYear + 1);
    } else {
      setViewMonth(viewMonth + 1);
    }
  }

  // Hitung grid hari
  const firstDayOfMonth = new Date(viewYear, viewMonth, 1);
  const lastDayOfMonth = new Date(viewYear, viewMonth + 1, 0);

  // Sunday = 0
  const startDayIndex = firstDayOfMonth.getDay();
  const daysInMonth = lastDayOfMonth.getDate();

  // Hari bulan sebelumnya
  const prevMonthLastDate = new Date(viewYear, viewMonth, 0).getDate();
  const cells: {
    dateStr: string;
    dayNum: number;
    isCurrentMonth: boolean;
  }[] = [];

  for (let i = startDayIndex - 1; i >= 0; i--) {
    const d = prevMonthLastDate - i;
    const prevDate = new Date(Date.UTC(viewYear, viewMonth - 1, d));
    cells.push({
      dateStr: prevDate.toISOString().slice(0, 10),
      dayNum: d,
      isCurrentMonth: false,
    });
  }

  // Hari bulan aktif
  for (let d = 1; d <= daysInMonth; d++) {
    const currDate = new Date(Date.UTC(viewYear, viewMonth, d));
    cells.push({
      dateStr: currDate.toISOString().slice(0, 10),
      dayNum: d,
      isCurrentMonth: true,
    });
  }

  // Hari bulan berikutnya
  const remaining = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= remaining; d++) {
    const nextDate = new Date(Date.UTC(viewYear, viewMonth + 1, d));
    cells.push({
      dateStr: nextDate.toISOString().slice(0, 10),
      dayNum: d,
      isCurrentMonth: false,
    });
  }

  const todayObj = new Date(todayStr);

  function handleSelectDate(dateStr: string) {
    onChange(dateStr);
    setIsOpen(false);
    triggerRef.current?.focus();
  }

  function handleClear() {
    handleSelectDate("");
  }

  function handleToday() {
    if (viewYear !== todayObj.getUTCFullYear() || viewMonth !== todayObj.getUTCMonth()) {
      setViewYear(todayObj.getUTCFullYear());
      setViewMonth(todayObj.getUTCMonth());
      return;
    }
    const schedule = scheduleMap.get(todayStr);
    if (!loadingSchedule && (!activeDays || openDates.has(todayStr)) && (!schedule || schedule.isAvailable)) {
      handleSelectDate(todayStr);
    }
  }

  // Format label terpilih
  let displayLabel = "Pilih Jadwal";
  let isSelectedAvailable = true;
  if (value) {
    const d = new Date(value + "T00:00:00Z");
    displayLabel = d.toLocaleDateString(language === "id" ? "id-ID" : language, {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Jakarta",
    });
    const sched = scheduleMap.get(value);
    isSelectedAvailable = sched ? sched.isAvailable : true;
  }

  return (
    <div className="relative w-full" ref={containerRef} onKeyDown={(event) => {
      if (isOpen && event.key === "Escape") {
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    }}>
      {/* Trigger Button di Form Pencarian */}
      <button
        type="button"
        ref={triggerRef}
        onClick={toggleCalendar}
        aria-label={value ? `Tanggal sewa: ${displayLabel}` : "Pilih tanggal sewa"}
        className="w-full flex items-center justify-between text-left cursor-pointer focus:outline-none"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
      >
        <span
          className={`text-xs sm:text-sm font-semibold truncate ${
            value
              ? isSelectedAvailable
                ? "text-white font-bold"
                : "text-rose-300 font-bold"
              : "text-white"
          } drop-shadow-sm`}
        >
          {value ? displayLabel : phrase("Pilih tanggal")}
        </span>

        <ChevronDown
          size={16}
          className={`text-white/80 transition-transform ${
            isOpen ? "rotate-180" : ""
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Kalender sewa"
          data-below={placement?.below || undefined}
          style={{ maxHeight: placement?.maxHeight }}
          className={`${styles.calendarPopover} absolute left-1/2 -translate-x-1/2 sm:left-auto sm:right-0 sm:translate-x-0 z-50 rounded-2xl shadow-[0_20px_60px_-10px_rgba(0,0,0,0.45)] border p-3 sm:p-3.5 w-[275px] sm:w-[285px] max-w-[calc(100vw-36px)] max-h-[85vh] overflow-y-auto font-sans motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-95 duration-150`}
        >
          {/* Header Kalender: Bulan, Tahun & Panah Navigasi */}
          <div className="flex items-center justify-between pb-2 border-b border-[var(--line)]">
            <div className="flex items-center gap-1.5 font-bold text-xs sm:text-[13px] text-[color:var(--ink)]">
              <span>{monthNames[viewMonth]} {viewYear}</span>
            </div>

            <div className="flex items-center gap-0.5 text-[color:var(--mist)]">
              <button
                type="button"
                onClick={prevMonth}
                disabled={month <= todayStr.slice(0, 7)}
                className="grid size-10 place-items-center rounded-md hover:bg-[var(--raised)] text-[color:var(--mist)] hover:text-[color:var(--ink)] transition cursor-pointer disabled:opacity-35"
                title={phrase("Bulan Sebelumnya")}
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                onClick={nextMonth}
                disabled={month >= maxDate.slice(0, 7)}
                className="grid size-10 place-items-center rounded-md hover:bg-[var(--raised)] text-[color:var(--mist)] hover:text-[color:var(--ink)] transition cursor-pointer disabled:opacity-35"
                title={phrase("Bulan Berikutnya")}
              >
                <ChevronRight size={15} />
              </button>
            </div>
          </div>

          {/* Header Hari: Su Mo Tu We Th Fr Sa */}
          <div className="grid grid-cols-7 gap-0.5 text-center text-[10px] font-semibold text-[color:var(--mist)] pt-2 pb-1">
            {dayLabels.map((day) => (
              <div key={day} className="py-0.5">
                {day}
              </div>
            ))}
          </div>
          {lookup && (loadingSchedule || activeDays === null) && <p role="status" className="py-1 text-center text-xs text-[color:var(--mist)]"><LocalizedText text={loadingSchedule ? "Memuat jadwal…" : "Jadwal belum dimuat. Anda masih bisa mencari."} /></p>}

          {/* Grid Tanggal Kalender Kompak */}
          <div className="grid grid-cols-7 gap-0.5 text-center text-[11px]">
            {cells.map((cell) => {
              const isOutsideRange = cell.dateStr < todayStr || cell.dateStr > maxDate;
              const isToday = cell.dateStr === todayStr;
              const isSelected = cell.dateStr === value;
              const schedule = scheduleMap.get(cell.dateStr);

              // Logika Tanggal Tersedia vs Tidak Tersedia (Di-set oleh Admin/Pemilik)
              const isBlockedByAdmin =
                cell.isCurrentMonth &&
                !isOutsideRange &&
                (activeDays ? !openDates.has(cell.dateStr) : Boolean(schedule && !schedule.isAvailable));

              // Tanggal Gelap (Mati / Tidak Bisa Diklik)
              if (!cell.isCurrentMonth || isOutsideRange || isBlockedByAdmin || loadingSchedule) {
                return (
                  <div
                    key={cell.dateStr}
                    className={`h-9 w-full flex items-center justify-center rounded-md text-[10px] select-none ${
                      isBlockedByAdmin
                        ? "text-neutral-400 bg-[var(--raised)] cursor-not-allowed line-through font-medium"
                        : "text-[#8d969c] cursor-not-allowed"
                    }`}
                    title={
                      isBlockedByAdmin
                        ? `Jadwal Ditutup: ${schedule?.reason || "Tidak tersedia"}`
                        : undefined
                    }
                  >
                    {cell.dayNum}
                  </div>
                );
              }

              // Tanggal Cerah (Bisa Diklik & Siap Booking)
              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  onClick={() => handleSelectDate(cell.dateStr)}
                  className={`h-9 w-full flex items-center justify-center rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                    isSelected
                      ? "border border-[var(--gold)] bg-[var(--gold)] text-[color:var(--on-gold)] shadow-xs"
                      : isToday
                      ? "bg-neutral-800 text-white font-extrabold hover:bg-neutral-900"
                      : "text-[color:var(--ink)] hover:bg-[var(--raised)] hover:text-[color:var(--gold)]"
                  }`}
                  title={(openDates.get(cell.dateStr)?.needs_confirmation ?? schedule?.needsConfirmation ?? !schedule) ? "Dapat diajukan" : "Tersedia untuk diajukan"}
                >
                  {cell.dayNum}
                </button>
              );
            })}
          </div>

          {/* Footer Status & Aksi Bersatu Rapi */}
          <div className="mt-2.5 pt-2 border-t border-[var(--line)] flex items-center justify-between text-[10px] text-[color:var(--mist)]">
            <div className="flex items-center gap-2.5">
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>{phrase("Dapat dipilih")}</span>
              </span>
              <span className="flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-neutral-300" />
                <span>{phrase("Tutup")}</span>
              </span>
            </div>

            <div className="flex items-center gap-2 font-bold text-[color:var(--gold)]">
              <button
                type="button"
                onClick={handleClear}
                className="hover:underline cursor-pointer"
              >
                {phrase("Reset")}
              </button>
              <span className="text-[#8d969c]">·</span>
              <button
                type="button"
                onClick={handleToday}
                className="hover:underline cursor-pointer"
              >
                {phrase("Hari Ini")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
