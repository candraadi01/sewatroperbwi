"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useState, type FormEvent } from "react";
import { ChevronDown, LockKeyhole } from "lucide-react";

const input = "mt-1 min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base dark:border-neutral-700 dark:bg-neutral-900";
const fields = [
  { name: "currentPassword", label: "Kata sandi saat ini", autoComplete: "current-password" },
  { name: "newPassword", label: "Kata sandi baru", autoComplete: "new-password" },
  { name: "confirmPassword", label: "Ulangi kata sandi baru", autoComplete: "new-password" },
];

export function ChangePasswordForm() {
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = String(values.get("currentPassword") ?? "");
    const newPassword = String(values.get("newPassword") ?? "");
    if (newPassword !== values.get("confirmPassword")) {
      setFeedback({ error: true, text: "Konfirmasi kata sandi baru belum cocok." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Kata sandi belum dapat diganti.");
      form.reset();
      setFeedback({ error: false, text: "Kata sandi berhasil diganti." });
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Kata sandi belum dapat diganti." });
    } finally {
      setSaving(false);
    }
  }

  return <details className="group max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-xs dark:border-neutral-800 dark:bg-neutral-900">
    <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 font-bold sm:px-5 [&::-webkit-details-marker]:hidden">
      <LockKeyhole size={17} className="text-[#327691] dark:text-sky-300" aria-hidden="true" />
      <LocalizedText text={"Ganti kata sandi"} />
      <ChevronDown size={16} className="ms-auto group-open:rotate-180" aria-hidden="true" />
    </summary>
    <form className="space-y-3 border-t border-slate-100 p-4 sm:p-5 dark:border-neutral-800" method="post" onSubmit={changePassword}>
      <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
        {fields.map(({ name, label, autoComplete }) => <label key={name} className={`text-sm font-semibold ${name === "currentPassword" ? "sm:col-span-2" : ""}`}>{label}
          <input name={name} type="password" autoComplete={autoComplete} required
            minLength={name === "currentPassword" ? 1 : 8} maxLength={name === "currentPassword" ? 512 : 72} className={input} />
        </label>)}
      </fieldset>
      <p className="text-xs text-slate-600 dark:text-neutral-300"><LocalizedText text={"Gunakan minimal 8 karakter untuk kata sandi baru."} /></p>
      {feedback && <p role={feedback.error ? "alert" : "status"} className={`text-sm ${feedback.error ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}`}>{feedback.text}</p>}
      <button type="submit" disabled={saving} className="min-h-11 w-full rounded-xl bg-[#296780] px-4 text-sm font-bold text-white hover:bg-[#23566c] disabled:opacity-50 sm:w-auto">
        <LocalizedText text={saving ? "Menyimpan…" : "Simpan kata sandi"} />
      </button>
    </form>
  </details>;
}
