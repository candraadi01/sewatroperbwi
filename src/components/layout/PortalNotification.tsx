"use client";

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
  role?: "admin" | "owner" | "buyer";
  userId?: string;
}

function getLocalIds(key: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function saveLocalIds(key: string, set: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    const arr = Array.from(set).slice(-150);
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    // Abaikan masalah storage quota
  }
}

export function PortalNotification({ role, userId }: PortalNotificationProps) {
  void role;
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeUserId, setActiveUserId] = useState<string | undefined>(userId);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const bellRef = useRef<HTMLButtonElement>(null);

  const readKey = activeUserId ? `portal_notif_read_${activeUserId}` : "portal_notif_read";
  const dismissedKey = activeUserId ? `portal_notif_dismissed_${activeUserId}` : "portal_notif_dismissed";

  // Ambil notifikasi dari API backend dan sinkronkan dengan cache persisten lokal
  const fetchNotifications = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", {
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
      });
      if (res.ok) {
        const data = await res.json();
        const effectiveUid = data.userId || userId;
        if (effectiveUid && effectiveUid !== activeUserId) {
          setActiveUserId(effectiveUid);
        }

        const rKey = effectiveUid ? `portal_notif_read_${effectiveUid}` : "portal_notif_read";
        const dKey = effectiveUid ? `portal_notif_dismissed_${effectiveUid}` : "portal_notif_dismissed";
        const localRead = getLocalIds(rKey);
        const localDismissed = getLocalIds(dKey);

        if (Array.isArray(data.notifications)) {
          const merged = data.notifications
            .filter((n: NotificationItem) => !localDismissed.has(n.id))
            .map((n: NotificationItem) => ({
              ...n,
              read: Boolean(n.read || localRead.has(n.id)),
            }));
          setNotifications(merged);
        }
      }
    } catch (err) {
      console.error("[PortalNotification] fetch error:", err);
    } finally {
      setLoading(false);
    }
  }, [userId, activeUserId]);

  // Mount awal & polling background berkala (tanpa me-reset status baca/hapus pengguna)
  useEffect(() => {
    let isMounted = true;
    async function initFetch() {
      try {
        const res = await fetch("/api/notifications", {
          headers: { "Content-Type": "application/json" },
          cache: "no-store",
        });
        if (res.ok && isMounted) {
          const data = await res.json();
          const effectiveUid = data.userId || userId;
          if (effectiveUid) {
            setActiveUserId(effectiveUid);
          }

          const rKey = effectiveUid ? `portal_notif_read_${effectiveUid}` : "portal_notif_read";
          const dKey = effectiveUid ? `portal_notif_dismissed_${effectiveUid}` : "portal_notif_dismissed";
          const localRead = getLocalIds(rKey);
          const localDismissed = getLocalIds(dKey);

          if (Array.isArray(data.notifications)) {
            const merged = data.notifications
              .filter((n: NotificationItem) => !localDismissed.has(n.id))
              .map((n: NotificationItem) => ({
                ...n,
                read: Boolean(n.read || localRead.has(n.id)),
              }));
            setNotifications(merged);
          }
        }
      } catch (err) {
        console.error("[PortalNotification] init error:", err);
      }
    }

    initFetch();
    const interval = setInterval(initFetch, 45000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [userId]);

  // Tutup dropdown saat klik di luar
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Tandai semua notifikasi sudah dibaca (Realtime & Persisten)
  const markAllAsRead = async () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length === 0) return;

    // Optimistic UI update seketika
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));

    // Simpan ke localStorage agar tidak kembali normal saat di-refresh
    const localRead = getLocalIds(readKey);
    notifications.forEach((n) => localRead.add(n.id));
    saveLocalIds(readKey, localRead);

    try {
      await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true, readIds: notifications.map((n) => n.id) }),
      });
    } catch (err) {
      console.error("[PortalNotification] markAllAsRead error:", err);
    }
  };

  // Tandai satu notifikasi sudah dibaca (Realtime & Persisten)
  const markAsRead = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    const target = notifications.find((n) => n.id === id);
    if (!target || target.read) return;

    // Optimistic UI update
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n))
    );

    // Simpan ke localStorage
    const localRead = getLocalIds(readKey);
    localRead.add(id);
    saveLocalIds(readKey, localRead);

    try {
      await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
    } catch (err) {
      console.error("[PortalNotification] markAsRead error:", err);
    }
  };

  // Hapus satu notifikasi (Realtime & Persisten)
  const deleteNotification = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    // Optimistic UI update seketika
    setNotifications((prev) => prev.filter((n) => n.id !== id));

    // Simpan ke localStorage dismissed
    const localDismissed = getLocalIds(dismissedKey);
    localDismissed.add(id);
    saveLocalIds(dismissedKey, localDismissed);

    try {
      await fetch(`/api/notifications?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });
    } catch (err) {
      console.error("[PortalNotification] deleteNotification error:", err);
    }
  };

  // Bersihkan semua notifikasi (Realtime & Persisten)
  const clearAll = async () => {
    if (notifications.length === 0) return;
    const allIds = notifications.map((n) => n.id);

    // Optimistic UI update
    setNotifications([]);

    // Simpan ke localStorage
    const localDismissed = getLocalIds(dismissedKey);
    allIds.forEach((id) => localDismissed.add(id));
    saveLocalIds(dismissedKey, localDismissed);

    try {
      await fetch("/api/notifications", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ allIds }),
      });
    } catch (err) {
      console.error("[PortalNotification] clearAll error:", err);
    }
  };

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
                Notifikasi
              </span>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300 text-[10px] font-bold">
                  {unreadCount} baru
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

          {/* List Notifications */}
          <div className="max-h-[min(25rem,65dvh)] divide-y divide-slate-100 overflow-y-auto overscroll-contain dark:divide-neutral-800">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-neutral-400">
                <CheckCircle2 size={32} className="mx-auto text-emerald-500/70 mb-2" />
                <p role="status" className="text-sm text-neutral-700 dark:text-neutral-200">{loading ? "Memuat notifikasi…" : "Belum ada notifikasi."}</p>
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
