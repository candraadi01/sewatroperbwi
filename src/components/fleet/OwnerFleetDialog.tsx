"use client";

import { LocalizedText } from "@/lib/i18n/LocalizedText";
import { useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function OwnerFleetDialog({ title, trigger, className, invalid, children }: {
  title: string;
  trigger: ReactNode;
  className: string;
  invalid?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => dialog.current?.showModal()}>{trigger}</button>
      <dialog ref={dialog} aria-label={title} className="fixed inset-x-0 bottom-0 top-auto mx-auto mb-0 max-h-[90dvh] w-full max-w-3xl overflow-y-auto rounded-t-3xl bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/60 sm:inset-0 sm:m-auto sm:max-h-[85dvh] sm:rounded-3xl sm:p-6 dark:bg-neutral-900 dark:text-neutral-100">
        <div className="flex min-w-0 items-center justify-between gap-2 border-b border-slate-100 pb-2 dark:border-neutral-800">
          <h2 className="wrap-break-word text-lg font-extrabold">{title}</h2>
          <button type="button" onClick={() => dialog.current?.close()} className="grid size-11 shrink-0 place-items-center rounded-xl border border-slate-200 hover:bg-slate-50 dark:border-neutral-700 dark:hover:bg-neutral-800" aria-label="Tutup formulir"><X size={18} aria-hidden="true" /></button>
        </div>
        {invalid && <p role="alert" className="mt-3 rounded-xl bg-rose-50 p-2.5 text-sm text-rose-900 dark:bg-rose-950 dark:text-rose-200"><LocalizedText text={"Perubahan belum tersimpan. Periksa data armada."} /></p>}
        {children}
      </dialog>
    </>
  );
}
