"use client";

import { LocalizedText, LocalizedInput } from "@/lib/i18n/LocalizedText";
import { useState, useEffect, useEffectEvent, type FormEvent } from "react";
import { TimeListEditor } from "./TimeListEditor";
import {
  ChevronLeft,
  ChevronRight,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Unlock,
  Clock,
  Car,
  Save,
  Check,
  Zap,
  CheckSquare,
  Square,
  ChevronDown,
  SlidersHorizontal,
} from "lucide-react";
import type { DateScheduleItem } from "@/lib/services/schedule";

const wibDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });

function calendarDate(d: Date) {
  return String(d.getFullYear()) + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

export function ScheduleCalendarManager({ packageId: selectedCatalogId, packageName, defaultStartTime, initialMonth, onDepartureSaved }: {
  packageId: string; packageName: string; defaultStartTime: string | null; initialMonth?: string;
  onDepartureSaved?: (times: string) => void;
}) {
  const today = wibDate.format(new Date());
  const initialDay = initialMonth && initialMonth !== today.slice(0, 7) ? initialMonth + "-01" : today;
  const [currentDate, setCurrentDate] = useState(() => new Date(initialDay + "T12:00:00"));
  const [scheduleData, setScheduleData] = useState<Record<string, DateScheduleItem>>({});
  const [loading, setLoading] = useState(true);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return initialDay;
  });
  const [selectedStatus, setSelectedStatus] = useState<boolean>(true);
  const [selectedReason, setSelectedReason] = useState<string>("");
  const [selectedMaxUnits, setSelectedMaxUnits] = useState<number | undefined>();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [savingDepartureTime, setSavingDepartureTime] = useState(false);

  // Batch & Multi-Select state
  const [isMultiSelectMode, setIsMultiSelectMode] = useState<boolean>(false);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [showRangeBar, setShowRangeBar] = useState<boolean>(false);
  const [rangeStart, setRangeStart] = useState<string>(() => wibDate.format(new Date()));
  const [rangeEnd, setRangeEnd] = useState<string>(() => {
    const d = new Date(wibDate.format(new Date()) + "T12:00:00");
    d.setDate(d.getDate() + 6);
    return calendarDate(d);
  });
  const [batchReason, setBatchReason] = useState<string>("Penyesuaian operasional armada");
  const [batchSubmitting, setBatchSubmitting] = useState<boolean>(false);

  // Tahun & bulan saat ini
  const year = currentDate.getFullYear();
  const month = currentDate.getMonth(); // 0-indexed

  const firstDayOfMonth = new Date(year, month, 1);
  const lastDayOfMonth = new Date(year, month + 1, 0);

  const startRange = calendarDate(new Date(year, month, -6));
  const endRange = calendarDate(new Date(year, month + 1, 7));

  const monthNames = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember"
  ];
  const currentYear = Number(wibDate.format(new Date()).slice(0, 4));
  const yearsList = [...new Set([currentYear - 1, currentYear, currentYear + 1, currentYear + 2, year])].sort((a, b) => a - b);
  const dayNames = ["Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];

  // Fetch ketersediaan jadwal
  async function fetchSchedule(signal?: AbortSignal) {
    setLoading(true);
    try {
      const url = "/api/schedule/availability?legacy=1&start=" + startRange + "&end=" + endRange + "&productId=" + encodeURIComponent(selectedCatalogId);
      const res = await fetch(url, { cache: "no-store", signal });
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        const map: Record<string, DateScheduleItem> = {};
        json.data.forEach((item: DateScheduleItem) => {
          map[item.date] = item;
        });
        if (!signal?.aborted) setScheduleData(map);
      } else throw new Error("Jadwal paket belum dapat dimuat.");
    } catch {
      if (!signal?.aborted) {
        setScheduleData({});
        setFeedback({ type: "error", message: "Jadwal paket belum dapat dimuat." });
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }

  const refreshScheduleOnChange = useEffectEvent((signal: AbortSignal) => { void fetchSchedule(signal); });
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => refreshScheduleOnChange(controller.signal), 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [startRange, endRange, selectedCatalogId]);

  // Sync saat tanggal dipilih di mode normal
  useEffect(() => {
    const item = scheduleData[selectedDate];
    const timer = window.setTimeout(() => {
      setSelectedStatus(!item?.blackoutId);
      setSelectedReason(item?.reason || "");
      setSelectedMaxUnits(item?.maxUnits || undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [selectedDate, scheduleData]);

  // Simpan 1 Tanggal
  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/schedule/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: selectedDate,
          isAvailable: selectedStatus,
          reason: !selectedStatus ? (selectedReason.trim() || "Jadwal ditutup oleh pengelola") : "",
          maxUnits: selectedMaxUnits,
          productId: selectedCatalogId,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setFeedback({
          type: "success",
          message: json.message || "Status tanggal berhasil disimpan!",
        });
        await fetchSchedule();
      } else {
        setFeedback({ type: "error", message: json.error || "Gagal menyimpan perubahan." });
      }
    } catch {
      setFeedback({ type: "error", message: "Kesalahan jaringan saat menyimpan." });
    } finally {
      setSaving(false);
      setTimeout(() => setFeedback(null), 4000);
    }
  }

  // Eksekusi Massal
  async function executeBatchAction(datesToUpdate: string[], isAvailable: boolean, reasonText?: string) {
    if (!datesToUpdate || datesToUpdate.length === 0) return;
    setBatchSubmitting(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/admin/schedule/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dates: datesToUpdate,
          isAvailable,
          reason: !isAvailable ? (reasonText?.trim() || "Jadwal ditutup oleh pengelola") : "",
          productId: selectedCatalogId,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setFeedback({
          type: "success",
          message: json.message || "Jadwal paket diperbarui.",
        });

        await fetchSchedule();

        setSelectedDates([]);
      } else {
        setFeedback({ type: "error", message: json.error || "Gagal memproses perubahan massal." });
      }
    } catch {
      setFeedback({ type: "error", message: "Terjadi gangguan koneksi saat pembaruan massal." });
    } finally {
      setBatchSubmitting(false);
      setTimeout(() => setFeedback(null), 4500);
    }
  }

  function handleApplyRange(isAvailable: boolean) {
    if (!rangeStart || !rangeEnd) return;
    if (rangeStart > rangeEnd || Date.parse(rangeEnd) - Date.parse(rangeStart) >= 90 * 86400000) {
      setFeedback({ type: "error", message: "Pilih rentang tanggal yang valid, maksimal 90 hari." });
      return;
    }
    const dates: string[] = [];
    const cur = new Date(rangeStart + "T00:00:00");
    const end = new Date(rangeEnd + "T00:00:00");
    while (cur <= end) {
      dates.push(calendarDate(cur));
      cur.setDate(cur.getDate() + 1);
    }
    executeBatchAction(dates, isAvailable, batchReason);
  }

  function handleBatchWeekend(isAvailable: boolean) {
    const weekendDates: string[] = [];
    const cur = new Date(firstDayOfMonth);
    while (cur <= lastDayOfMonth) {
      const day = cur.getDay();
      if (day === 0 || day === 6) {
        weekendDates.push(calendarDate(cur));
      }
      cur.setDate(cur.getDate() + 1);
    }
    executeBatchAction(weekendDates, isAvailable, isAvailable ? "" : "Libur Operasional Weekend");
  }

  function handleOpenEntireMonth() {
    const allDates: string[] = [];
    const cur = new Date(firstDayOfMonth);
    while (cur <= lastDayOfMonth) {
      allDates.push(calendarDate(cur));
      cur.setDate(cur.getDate() + 1);
    }
    executeBatchAction(allDates, true);
  }

  function toggleDateSelect(dateStr: string) {
    setSelectedDates((prev) =>
      prev.includes(dateStr) ? prev.filter((d) => d !== dateStr) : [...prev, dateStr]
    );
  }

  // Navigasi Bulan / Tahun
  function prevMonth() {
    setCurrentDate(new Date(year, month - 1, 1));
  }

  function nextMonth() {
    setCurrentDate(new Date(year, month + 1, 1));
  }

  function setMonthDirect(mIdx: number) {
    setCurrentDate(new Date(year, mIdx, 1));
  }

  function setYearDirect(yVal: number) {
    setCurrentDate(new Date(yVal, month, 1));
  }

  function goToday() {
    const today = wibDate.format(new Date());
    setCurrentDate(new Date(today + "T12:00:00"));
    setSelectedDate(today);
  }

  // Simpan jam keberangkatan
  async function handleSaveDepartureTime(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const departureTime = String(new FormData(event.currentTarget).get("departureTimes") ?? "");
    if (!selectedCatalogId || !departureTime.trim()) return;
    setSavingDepartureTime(true);
    try {
      const res = await fetch("/api/admin/schedule/toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_departure_time",
          productId: selectedCatalogId,
          defaultStartTime: departureTime.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        onDepartureSaved?.(departureTime);
        setFeedback({ type: "success", message: json.message || "Jam keberangkatan katalog berhasil disimpan!" });
      } else {
        setFeedback({ type: "error", message: json.error || "Gagal memperbarui jam keberangkatan." });
      }
    } catch {
      setFeedback({ type: "error", message: "Kesalahan jaringan saat menyimpan jam." });
    } finally {
      setSavingDepartureTime(false);
      setTimeout(() => setFeedback(null), 4000);
    }
  }

  // Kalender Grid Hari
  const daysInMonth = lastDayOfMonth.getDate();
  const startDayOfWeek = (firstDayOfMonth.getDay() + 6) % 7;
  const prevMonthLastDay = new Date(year, month, 0).getDate();

  const calendarCells = [];
  for (let i = startDayOfWeek - 1; i >= 0; i--) {
    const d = prevMonthLastDay - i;
    const dateStr = calendarDate(new Date(year, month - 1, d));
    calendarCells.push({ dateStr, dayNum: d, isCurrentMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = calendarDate(new Date(year, month, d));
    calendarCells.push({ dateStr, dayNum: d, isCurrentMonth: true });
  }
  const remainingCells = (7 - (calendarCells.length % 7)) % 7;
  for (let d = 1; d <= remainingCells; d++) {
    const dateStr = calendarDate(new Date(year, month + 1, d));
    calendarCells.push({ dateStr, dayNum: d, isCurrentMonth: false });
  }

  const todayStr = wibDate.format(new Date());

  return (
    <div className="space-y-4 font-sans">
      <h2 className="text-lg font-bold"><LocalizedText text={"Kalender"} />{" "}{packageName}</h2>
      <details className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-neutral-700 dark:bg-neutral-900 sm:p-4">
        <summary className="min-h-9 cursor-pointer text-sm font-semibold"><LocalizedText text={"Atur beberapa tanggal sekaligus"} /></summary>
      <div className="bg-white dark:bg-neutral-900 rounded-2xl border border-[#e4ebef] dark:border-neutral-800 p-3 sm:p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-neutral-200 flex items-center gap-1.5">
              <Zap size={14} className="text-[#327691]" />
              <LocalizedText text={"Aksi Cepat Penjadwalan:"} />
            </span>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {/* Toggle Mode Pilih Banyak */}
            <button
              type="button"
              onClick={() => {
                setIsMultiSelectMode((v) => !v);
                if (isMultiSelectMode) setSelectedDates([]);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold text-xs transition cursor-pointer border ${
                isMultiSelectMode
                  ? "bg-[#327691] text-white border-[#327691] shadow-xs"
                  : "bg-slate-50 hover:bg-slate-100 dark:bg-neutral-800 border-slate-200 text-slate-700 dark:text-neutral-200"
              }`}
            >
              {isMultiSelectMode ? <CheckSquare size={13} /> : <Square size={13} />}
              <span><LocalizedText text={isMultiSelectMode ? "Pilih Banyak: ON" : "Pilih Banyak"} /></span>
            </button>

            {/* Toggle Rentang Tanggal */}
            <button
              type="button"
              onClick={() => setShowRangeBar((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-neutral-800 border border-slate-200 text-slate-700 dark:text-neutral-200 text-xs font-bold transition cursor-pointer"
            >
              <SlidersHorizontal size={13} className="text-[#327691]" />
              <span><LocalizedText text={"Rentang Tanggal"} /></span>
            </button>
          </div>
        </div>

        {/* Tombol Preset 1-Klik Instan */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-neutral-800">
          <button
            type="button"
            disabled={batchSubmitting}
            onClick={() => handleBatchWeekend(false)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
          >
            <Lock size={11} />
            <span><LocalizedText text={"Tutup Semua Weekend"} /></span>
          </button>

          <button
            type="button"
            disabled={batchSubmitting}
            onClick={() => handleBatchWeekend(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
          >
            <Unlock size={11} />
            <span><LocalizedText text={"Buka Semua Weekend"} /></span>
          </button>

          <button
            type="button"
            disabled={batchSubmitting}
            onClick={handleOpenEntireMonth}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-[#245265] text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 size={11} />
            <span><LocalizedText text={"Buka pengajuan sebulan"} /></span>
          </button>
        </div>

        {/* Panel Form Rentang Tanggal Cepat (Dari - Sampai) */}
        {showRangeBar && (
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 space-y-3 animate-fadeIn">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2.5 items-end">
              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  <LocalizedText text={"Dari Tanggal:"} />
                </label>
                <input
                  type="date"
                  value={rangeStart}
                  onChange={(e) => setRangeStart(e.target.value)}
                  className="w-full text-xs font-bold px-2.5 py-2 bg-white dark:bg-neutral-700 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  <LocalizedText text={"Sampai Tanggal:"} />
                </label>
                <input
                  type="date"
                  value={rangeEnd}
                  onChange={(e) => setRangeEnd(e.target.value)}
                  className="w-full text-xs font-bold px-2.5 py-2 bg-white dark:bg-neutral-700 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[10.5px] font-bold text-slate-500 mb-1">
                  <LocalizedText text={"Alasan Penutupan (Jika Ditutup):"} />
                </label>
                <LocalizedInput
                  type="text"
                  value={batchReason}
                  onChange={(e) => setBatchReason(e.target.value)}
                  placeholder="Contoh: Perbaikan armada, Cuaca ekstrem"
                  className="w-full text-xs font-semibold px-2.5 py-2 bg-white dark:bg-neutral-700 border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200">
              <button
                type="button"
                disabled={batchSubmitting}
                onClick={() => handleApplyRange(false)}
                className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition flex items-center gap-1.5"
              >
                <Lock size={12} />
                <span><LocalizedText text={"Tutup Rentang Ini"} /></span>
              </button>
              <button
                type="button"
                disabled={batchSubmitting}
                onClick={() => handleApplyRange(true)}
                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition flex items-center gap-1.5"
              >
                <Unlock size={12} />
                <span><LocalizedText text={"Buka Rentang Ini"} /></span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Floating Bar Ketika Ada Tanggal Dipilih di Multi-Select Mode */}
      {isMultiSelectMode && selectedDates.length > 0 && (
        <div className="p-3.5 rounded-2xl bg-[#1e293b] text-white shadow-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 animate-slideUp">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-lg bg-[#327691] text-white flex items-center justify-center text-xs font-black">
              {selectedDates.length}
            </span>
            <span className="text-xs font-bold">
              {selectedDates.length}{" "}<LocalizedText text={"Tanggal Dipilih"} />
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={batchSubmitting}
              onClick={() => executeBatchAction(selectedDates, false, batchReason)}
              className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Lock size={12} />
              <span><LocalizedText text={"Tutup Semua Terpilih"} /></span>
            </button>

            <button
              type="button"
              disabled={batchSubmitting}
              onClick={() => executeBatchAction(selectedDates, true, "")}
              className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 transition"
            >
              <Unlock size={12} />
              <span><LocalizedText text={"Buka Semua Terpilih"} /></span>
            </button>

            <button
              type="button"
              onClick={() => setSelectedDates([])}
              className="px-2.5 py-1.5 rounded-xl bg-slate-700 text-slate-300 text-xs font-bold hover:bg-slate-600"
            >
              <LocalizedText text={"Batal"} />
            </button>
          </div>
        </div>
      )}

      {/* Feedback Toast */}
      </details>

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl border text-xs sm:text-sm font-bold flex items-center gap-2.5 animate-fadeIn ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-300 text-emerald-900"
              : "bg-rose-50 border-rose-300 text-rose-900"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
          ) : (
            <AlertTriangle size={16} className="text-rose-600 shrink-0" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}


      {/* 3. Grid Kalender & Panel Detail */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Kolom Kiri: Kalender dengan Navigasi Terpadu (Menjawab Masalah User: Bulan, Hari & Tahun Jelas) */}
        <div className="min-w-0 lg:col-span-2 bg-white dark:bg-neutral-900 rounded-3xl border border-[#e4ebef] dark:border-neutral-800 p-3 sm:p-5 shadow-xs space-y-3.5">
          {/* NAVIGASI BULAN & TAHUN LANGSUNG DI ATAS KALENDER (MOBILE-FRIENDLY & BESAR) */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 sm:rounded-2xl sm:border sm:border-slate-200/80 sm:bg-[#f8fafc] sm:p-3 sm:dark:border-neutral-700 sm:dark:bg-neutral-800">
            {/* Panah Kiri, Dropdown Bulan, Dropdown Tahun, Panah Kanan */}
            <div className="grid w-full min-w-0 grid-cols-[auto_minmax(0,1fr)_4rem_auto] items-center gap-1 sm:w-auto sm:grid-cols-[auto_auto_auto_auto] sm:gap-1.5">
              <button
                type="button"
                onClick={prevMonth}
                className="w-9 h-9 rounded-xl bg-white dark:bg-neutral-700 hover:bg-slate-100 text-slate-700 dark:text-neutral-200 border border-slate-200 dark:border-neutral-600 flex items-center justify-center transition cursor-pointer shadow-2xs"
                aria-label="Bulan sebelumnya"
              >
                <ChevronLeft size={18} />
              </button>

              {/* Dropdown Pemilih Bulan Cepat */}
              <div className="relative min-w-0">
                <select
                  aria-label="Bulan kalender"
                  value={month}
                  onChange={(e) => setMonthDirect(Number(e.target.value))}
                  className="h-11 w-full min-w-0 appearance-none rounded-xl border border-slate-200 bg-white pl-2 pr-5 text-xs font-bold text-slate-900 shadow-2xs focus-visible:outline-2 focus-visible:outline-[#327691] sm:pl-3 sm:pr-7 sm:text-sm dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-100"
                >
                  {monthNames.map((m, idx) => (
                    <option key={m} value={idx}>
                      {m}
                    </option>
                  ))}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-1.5 text-slate-400 sm:pr-2" aria-hidden="true">
                  <ChevronDown size={13} />
                </div>
              </div>

              {/* Dropdown Pemilih Tahun Cepat */}
              <div className="relative min-w-0">
                <select
                  aria-label="Tahun kalender"
                  value={year}
                  onChange={(e) => setYearDirect(Number(e.target.value))}
                  className="h-11 w-full min-w-0 appearance-none rounded-xl border border-slate-200 bg-white pl-2 pr-5 text-xs font-bold text-slate-900 shadow-2xs focus-visible:outline-2 focus-visible:outline-[#327691] sm:pl-2.5 sm:pr-6 sm:text-sm dark:border-neutral-600 dark:bg-neutral-700 dark:text-neutral-100"
                >
                  {yearsList.map((y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  ))}
                </select>
                <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-1.5 text-slate-400" aria-hidden="true">
                  <ChevronDown size={13} />
                </div>
              </div>

              <button
                type="button"
                onClick={nextMonth}
                className="w-9 h-9 rounded-xl bg-white dark:bg-neutral-700 hover:bg-slate-100 text-slate-700 dark:text-neutral-200 border border-slate-200 dark:border-neutral-600 flex items-center justify-center transition cursor-pointer shadow-2xs"
                aria-label="Bulan berikutnya"
              >
                <ChevronRight size={18} />
              </button>
            </div>

            {/* Tombol Hari Ini & Legenda Warna */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={goToday}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-[#e9f3f7] hover:bg-[#d5e9f1] text-[#327691] border border-[#cbe1ec] transition cursor-pointer"
              >
                <LocalizedText text={"Hari Ini"} />
              </button>

              <div className="hidden sm:flex items-center gap-2 text-[10.5px] font-bold">
                <span className="flex items-center gap-1 text-emerald-700">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <LocalizedText text={"Buka"} />
                </span>
                <span className="flex items-center gap-1 text-rose-600">
                  <span className="w-2 h-2 rounded-full bg-rose-500" />
                  <LocalizedText text={"Tutup"} />
                </span>
              </div>
            </div>
          </div>

          {/* Header Nama Hari */}
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-bold text-slate-500 dark:text-neutral-400 pb-0.5">
            {dayNames.map((d, idx) => (
              <div key={d} className={`py-1 ${idx >= 5 ? "text-amber-600 font-extrabold" : ""}`}>
                {d}
              </div>
            ))}
          </div>

          {/* Grid Tanggal Kalender (Responsif & Jelas di Mobile) */}
          <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
            {calendarCells.map((cell) => {
              const item = scheduleData[cell.dateStr];
              const isChecked = selectedDates.includes(cell.dateStr);
              const isSingleSelected = cell.dateStr === selectedDate;
              const isToday = cell.dateStr === todayStr;
              const isAvailable = item?.isAvailable ?? false;
              const booked = item?.bookedUnits || 0;
              const max = item?.maxUnits;

              return (
                <button
                  key={cell.dateStr}
                  type="button"
                  disabled={loading || !item}
                  aria-label={cell.dateStr + (item ? (isAvailable ? " buka" : " tutup atau penuh") : " belum dimuat")}
                  onClick={() => {
                    if (isMultiSelectMode) {
                      toggleDateSelect(cell.dateStr);
                    } else {
                      setSelectedDate(cell.dateStr);
                    }
                  }}
                  className={`min-h-[64px] sm:min-h-[78px] p-1.5 sm:p-2 rounded-xl sm:rounded-2xl border text-left flex flex-col justify-between transition-all cursor-pointer relative overflow-hidden ${
                    !cell.isCurrentMonth
                      ? "opacity-30 bg-neutral-50 dark:bg-neutral-800/40 border-dashed border-neutral-200"
                      : isMultiSelectMode && isChecked
                      ? "ring-2 ring-[#327691] border-[#327691] bg-[#e1f0f5] shadow-xs"
                      : !isMultiSelectMode && isSingleSelected
                      ? "ring-2 ring-[#327691] border-[#327691] bg-[#eef7fa] shadow-xs"
                      : isAvailable
                      ? "bg-[#fafcfd] dark:bg-neutral-800/60 border-emerald-200/70 hover:border-emerald-400"
                      : "bg-rose-50/70 dark:bg-rose-950/20 border-rose-200 hover:border-rose-400"
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs sm:text-sm font-extrabold ${
                        isToday
                          ? "w-5 h-5 sm:w-6 sm:h-6 rounded-full bg-[#327691] text-white flex items-center justify-center text-[10.5px] sm:text-xs"
                          : isChecked || (!isMultiSelectMode && isSingleSelected)
                          ? "text-[#327691]"
                          : "text-slate-800 dark:text-neutral-200"
                      }`}
                    >
                      {cell.dayNum}
                    </span>

                    {/* Status Dot / Checkbox Icon */}
                    {isMultiSelectMode ? (
                      <span
                        className={`w-3.5 h-3.5 rounded-sm flex items-center justify-center text-[9px] font-bold ${
                          isChecked ? "bg-[#327691] text-white" : "border border-slate-300 bg-white"
                        }`}
                      >
                        <LocalizedText text={isChecked ? "✓" : ""} />
                      </span>
                    ) : !item ? null : isAvailable ? (
                      <span className="w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-emerald-500 shadow-2xs" />
                    ) : (
                      <span title="Ditutup">
                        <Lock size={11} className="text-rose-600 shrink-0" />
                      </span>
                    )}
                  </div>

                  {/* Keterangan Status Tanggal (Lebih Ringkas & Tidak Sesak) */}
                  <div className="mt-0.5 w-full">
                    {!item ? null : isAvailable ? (
                      <div>
                        <span className="text-[9px] sm:text-[10px] font-black text-emerald-700 block leading-tight">
                          <LocalizedText text={"Buka"} />
                        </span>
                        <span className="text-[8.5px] sm:text-[9px] font-semibold text-slate-400 hidden sm:block">
                          {max ? booked + "/" + max : booked + " unit"}
                        </span>
                      </div>
                    ) : (
                      <div>
                        <span className="text-[9px] sm:text-[10px] font-black text-rose-700 block leading-tight truncate">
                          <LocalizedText text={item.blackoutId ? "Tutup" : "Penuh"} />
                        </span>
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Kolom Kanan: Detail & Form Edit Tanggal Terpilih */}
        <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-[#e4ebef] dark:border-neutral-800 p-4 sm:p-5 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-100 dark:border-neutral-800">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#327691] block">
              {packageName}
            </span>
            <h3 className="text-base sm:text-lg font-black text-[#1e293b] dark:text-neutral-100 mt-0.5">
              {new Date(selectedDate + "T00:00:00Z").toLocaleDateString("id-ID", {
                weekday: "long",
                day: "numeric",
                month: "long",
                year: "numeric",
              })}
            </h3>
            <span className="font-mono text-[11px] text-slate-400 block">
              <LocalizedText text={"Tanggal:"} />{" "}{selectedDate}
            </span>
          </div>

          {scheduleData[selectedDate]?.globalBlackout && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900"><LocalizedText text={"Tanggal ini ditutup untuk semua paket. Perubahan pada paket ini tidak membatalkan penutupan tersebut."} /></p>}
          {/* Toggle Buka / Tutup */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-800 dark:text-neutral-200 block">
              <LocalizedText text={"Status Ketersediaan Tanggal Ini"} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSelectedStatus(true)}
                className={`py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  selectedStatus
                    ? "bg-emerald-500 text-white border-emerald-500 shadow-xs"
                    : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Unlock size={13} />
                <span><LocalizedText text={"Buka pengajuan"} /></span>
              </button>

              <button
                type="button"
                onClick={() => setSelectedStatus(false)}
                className={`py-2 px-3 rounded-xl border font-bold text-xs flex items-center justify-center gap-1.5 transition cursor-pointer ${
                  !selectedStatus
                    ? "bg-rose-500 text-white border-rose-500 shadow-xs"
                    : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                }`}
              >
                <Lock size={13} />
                <span><LocalizedText text={"Tutup (Off)"} /></span>
              </button>
            </div>
          </div>

          {/* Alasan jika ditutup */}
          {!selectedStatus && (
            <div className="space-y-1 animate-fadeIn">
              <label className="text-[11px] font-bold text-slate-700 block">
                <LocalizedText text={"Alasan Penutupan:"} />
              </label>
              <LocalizedInput
                type="text"
                value={selectedReason}
                onChange={(e) => setSelectedReason(e.target.value)}
                placeholder="Contoh: Perbaikan armada, Cuaca ekstrem"
                className="w-full text-xs p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 focus:outline-none focus:ring-1 focus:ring-[#327691]"
              />
            </div>
          )}

          {/* Kapasitas Armada */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-bold text-slate-700">
                <LocalizedText text={"Batas kuota paket (unit)"} />
              </label>
              <span className="text-[10px] text-slate-500"><LocalizedText text={"Opsional"} /></span>
            </div>
            <div className="flex items-center gap-2">
              <Car size={15} className="text-[#327691]" />
              <LocalizedInput
                type="number"
                min={1}
                max={50}
                value={selectedMaxUnits ?? ""}
                placeholder="Biarkan kosong untuk mempertahankan kuota"
                aria-label="Batas kuota paket"
                onChange={(e) => setSelectedMaxUnits(e.target.value === "" ? undefined : e.target.valueAsNumber)}
                className="w-full text-xs font-bold p-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-900"
              />
            </div>
          </div>

          {/* Tombol Simpan Tanggal Ini */}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving || loading || !scheduleData[selectedDate] || (selectedMaxUnits !== undefined && (!Number.isInteger(selectedMaxUnits) || selectedMaxUnits < 1 || selectedMaxUnits > 50))}
            className="w-full py-2.5 rounded-xl bg-[#327691] hover:bg-[#263b46] text-white text-xs sm:text-sm font-extrabold shadow-sm transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {saving ? (
              <span><LocalizedText text={"Menyimpan..."} /></span>
            ) : (
              <>
                <Save size={14} />
                <span><LocalizedText text={"Simpan jadwal paket"} /></span>
              </>
            )}
          </button>

          {/* Bagian Pengaturan Jam Katalog (Jika Katalog Dipilih) */}
          {(
            <form onSubmit={handleSaveDepartureTime} className="space-y-2.5 border-t border-slate-100 pt-3">
              <span className="text-[11px] font-black uppercase tracking-wider text-slate-800 flex items-center gap-1">
                <Clock size={13} className="text-[#327691]" />
                <LocalizedText text={"Jam Keberangkatan Katalog:"} />
              </span>
              <TimeListEditor name="departureTimes" initialValue={defaultStartTime || "08:00"} compact />
              <button
                type="submit"
                disabled={savingDepartureTime}
                className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-slate-800 px-3 text-sm font-bold text-white hover:bg-slate-900 disabled:opacity-50"
              >
                <Check size={13} />
                <span><LocalizedText text={"Simpan Jam Katalog"} /></span>
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
