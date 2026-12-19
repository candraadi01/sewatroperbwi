"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Bell, 
  Check, 
  Trash2, 
  Calendar, 
  CreditCard, 
  Car, 
  Info, 
  CheckCircle2,
  Loader2,
  X
} from "lucide-react";

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  time: string;
  read: boolean;
  type: "booking" | "payment" | "fleet" | "system";
  href?: string;
}

interface PortalNotificationProps {
  role: "admin" | "owner" | "buyer";
  userId: string;
}

export function PortalNotification({ role, userId }: PortalNotificationProps) {
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const dropdownRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);
  const requestVersion = useRef(0);
  const updating = useRef(false);

  const fetchNotifications = useCallback(async () => {
    if (updating.current) return;
    const version = ++requestVersion.current;
    try {
      const res = await fetch("/api/notifications?portal=" + role, { cache: "no-store" });
      if (!res.ok) throw new Error("Notifikasi belum dapat dimuat.");
      const data = await res.json();
      if (version !== requestVersion.current || data.userId !== userId) return;
      setNotifications(data.notifications);
      setError("");
    } catch {
      if (version === requestVersion.current) setError("Notifikasi belum dapat dimuat.");
    } finally {
      if (version === requestVersion.current) setLoading(false);
    }
  }, [role, userId]);

  useEffect(() => {
    function refreshWhenVisible() {
      if (!document.hidden) void fetchNotifications();
    }
    function closeOutside(event: MouseEvent) {
      if (!dropdownRef.current?.contains(event.target as Node)) setOpen(false);
    }
    refreshWhenVisible();
    const interval = window.setInterval(refreshWhenVisible, 20000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    document.addEventListener("mousedown", closeOutside);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      document.removeEventListener("mousedown", closeOutside);
    };
  }, [fetchNotifications]);

  async function updateNotifications(ids: string[], action: "read" | "dismiss") {
    if (!ids.length || updating.current) return;
    updating.current = true;
    requestVersion.current++;
    const selected = new Set(ids);
    try {
      const res = await fetch("/api/notifications", {
        method: action === "read" ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids }),
        keepalive: true,
      });
      if (!res.ok) throw new Error("Status notifikasi belum dapat disimpan.");
      setNotifications((items) => action === "read"
        ? items.map((item) => selected.has(item.id) ? { ...item, read: true } : item)
        : items.filter((item) => !selected.has(item.id)));
      setError("");
    } catch {
      setError("Status notifikasi belum tersimpan. Coba lagi.");
    } finally {
      updating.current = false;
      setLoading(false);
    }
  }

  const markAllAsRead = () => updateNotifications(notifications.filter((item) => !item.read).map(({ id }) => id), "read");
  const markAsRead = (id: string, event?: React.MouseEvent) => {
    event?.stopPropagation();
    if (notifications.some((item) => item.id === id && !item.read)) void updateNotifications([id], "read");
  };
  const deleteNotification = (id: string, event: React.MouseEvent) => {
    event.stopPropagation();
    void updateNotifications([id], "dismiss");
  };
  const clearAll = () => updateNotifications(notifications.map(({ id }) => id), "dismiss");

  const unreadCount = notifications.filter((n) => !n.read).length;

  function getIcon(type: NotificationItem["type"]) {
    switch (type) {
      case "booking":
        return <Calendar size={15} className="text-[#327691]" />;
      case "payment":
        return <CreditCard size={15} className="text-emerald-600" />;
      case "fleet":
        return <Car size={15} className="text-amber-600" />;
      default:
        return <Info size={15} className="text-sky-600" />;
    }
  }

  return (
    <div className="sm:relative" ref={dropdownRef} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        setOpen(false);
        bellRef.current?.focus();
      }
    }}>
      {/* Bell Notification Button (Minimalis & Elegan Persis Foto 2) */}
      <button
        type="button"
        ref={bellRef}
        onClick={() => {
          const nextOpen = !open;
          setOpen(nextOpen);
          if (nextOpen) {
            setLoading(true);
            void fetchNotifications();
          }
        }}
        className="relative grid size-11 place-items-center rounded-full text-neutral-600 hover:bg-neutral-100 focus-visible:outline-2 focus-visible:outline-[#327691] dark:text-neutral-300 dark:hover:bg-neutral-800"
        aria-label={unreadCount > 0 ? `Notifikasi, ${unreadCount} belum dibaca` : "Notifikasi"}
        aria-expanded={open}
        aria-controls={open ? "portal-notifications" : undefined}
      >
        <Bell size={19} strokeWidth={2} />
        {unreadCount > 0 && (
          <span aria-hidden="true" className="absolute right-1 top-1 grid size-4 place-items-center rounded-full bg-red-600 text-[9px] font-bold text-white">
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown Popover */}
      {open && (
        <div id="portal-notifications" className="absolute inset-x-3 top-full z-50 mt-1.5 overflow-hidden rounded-2xl border border-slate-200 bg-white text-sm shadow-xl sm:left-auto sm:right-0 sm:w-96 dark:border-neutral-700 dark:bg-neutral-900">
          {/* Header */}
          <div className="flex min-h-14 items-center justify-between gap-2 border-b border-slate-200 px-3 dark:border-neutral-800">
            <div className="flex items-center gap-2">
              <span className="font-bold text-sm text-[#263b46] dark:text-neutral-100">
                <LocalizedText text={"Notifikasi"} />
              </span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 text-[10px] font-bold">
                  {unreadCount}{" "}<LocalizedText text={"baru"} />
                </span>
              )}
              {loading && <Loader2 size={13} className="animate-spin text-neutral-400" />}
            </div>

            <div className="flex items-center gap-1.5">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllAsRead}
                  className="grid size-11 place-items-center rounded-lg text-[#296780] hover:bg-[#e9f3f7] dark:text-sky-300 dark:hover:bg-neutral-800"
                  aria-label="Tandai semua sudah dibaca"
                  title="Tandai semua sudah dibaca"
                >
                  <Check size={18} aria-hidden="true" />
                </button>
              )}
              {notifications.length > 0 && (
                <button
                  type="button"
                  onClick={clearAll}
                  className="grid size-11 place-items-center rounded-lg text-neutral-600 hover:bg-red-50 hover:text-red-700 dark:text-neutral-300 dark:hover:bg-red-950/30"
                  aria-label="Hapus semua notifikasi"
                  title="Bersihkan semua notifikasi"
                >
                  <Trash2 size={17} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {error && <p role="alert" className="px-3 py-2 text-xs text-rose-700 dark:text-rose-300">{error}</p>}
          {/* List Notifications */}
          <div className="max-h-[min(25rem,65dvh)] divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-neutral-800">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-neutral-400">
                <CheckCircle2 size={32} className="mx-auto text-emerald-500/70 mb-2" />
                <p role="status" className="text-sm text-neutral-700 dark:text-neutral-200"><LocalizedText text={loading ? "Memuat notifikasi…" : error ? "Buka kembali untuk mencoba lagi." : "Belum ada notifikasi."} /></p>
              </div>
            ) : (
              notifications.map((item) => (
                <div
                  key={item.id}
                  className={`grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-2 px-3 py-2.5 ${
                    !item.read ? "bg-[#f4f9fb] dark:bg-neutral-800/20" : ""
                  }`}
                >
                  <div className="w-8 h-8 rounded-xl bg-white dark:bg-neutral-800 border border-[#e4ebef] dark:border-neutral-700 flex items-center justify-center shrink-0 shadow-2xs mt-0.5">
                    {getIcon(item.type)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-start gap-1.5">
                      {!item.read && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-[#327691]" role="img" aria-label="Belum dibaca" />}
                      {item.href ? <Link href={item.href} onClick={() => {
                        void markAsRead(item.id);
                        setOpen(false);
                      }} className="block break-words text-sm font-semibold text-[#263b46] hover:underline dark:text-neutral-100">{item.title}</Link>
                        : <p className="break-words text-sm font-semibold text-[#263b46] dark:text-neutral-100">{item.title}</p>}
                    </div>
                    <p className={`mt-0.5 break-words text-xs leading-relaxed text-neutral-600 dark:text-neutral-300 ${item.href ? "line-clamp-2" : ""}`}>{item.message}</p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-neutral-400">{item.time}</p>
                  </div>

                  {/* Action buttons (Tandai Dibaca & Hapus Notifikasi) */}
                  <div className="flex flex-col">
                    {!item.read && (
                      <button
                        type="button"
                        onClick={(e) => markAsRead(item.id, e)}
                        className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-[#e9f3f7] dark:text-neutral-300 dark:hover:bg-neutral-700"
                        aria-label="Tandai sudah dibaca"
                        title="Tandai sudah dibaca"
                      >
                        <Check size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => deleteNotification(item.id, e)}
                      className="grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-red-50 hover:text-red-700 dark:text-neutral-300 dark:hover:bg-red-950/30"
                      aria-label="Hapus notifikasi ini"
                      title="Hapus notifikasi ini"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
