"use client";

import { LocalizedText, LocalizedInput, LocalizedOption } from "@/lib/i18n/LocalizedText";
import { useState } from "react";
import { User, Phone, Mail, Building2, CheckCircle2, Shield, Loader2, AlertCircle, Globe, Code } from "lucide-react";
import { ownerAccountNumberPattern, ownerBankNames } from "@/lib/owner-payout-account";

interface InitialData {
  fullName: string;
  email: string;
  phone: string;
  poName: string;
  bankName: string;
  accountNumber: string;
  accountHolder: string;
  briAccount?: string;
  bcaAccount?: string;
  businessEmail?: string;
  developerCredit?: string;
}

export function OwnerProfileClient({ initialData, canEditSiteSettings }: { initialData: InitialData; canEditSiteSettings: boolean }) {
  const [formData, setFormData] = useState<InitialData>(initialData);
  const [isSaving, setIsSaving] = useState(false);
  const [successMessage, setSuccessMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const hasAccountData = Boolean(formData.bankName || formData.accountNumber || formData.accountHolder);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setIsSaving(true);
    setSuccessMessage("");
    setErrorMessage("");

    try {
      const { email: _email, briAccount, bcaAccount, businessEmail, developerCredit, ...profile } = formData;
      const changes = canEditSiteSettings
        ? {
          ...profile,
          ...(briAccount !== initialData.briAccount && { briAccount }),
          ...(bcaAccount !== initialData.bcaAccount && { bcaAccount }),
          ...(businessEmail !== initialData.businessEmail && { businessEmail }),
          ...(developerCredit !== initialData.developerCredit && { developerCredit }),
        }
        : profile;
      const res = await fetch("/api/owner/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changes),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal menyimpan profil.");
      }

      setSuccessMessage(data.message || "Profil berhasil diperbarui.");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Terjadi kesalahan saat menyimpan data.");
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Alert Notifikasi */}
      {successMessage && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs sm:text-sm font-semibold flex items-center gap-2.5 animate-in fade-in">
          <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {errorMessage && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-semibold flex items-center gap-2.5 animate-in fade-in">
          <AlertCircle size={18} className="text-rose-600 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Identitas Pemilik */}
        <div className="p-6 rounded-2xl bg-white border border-[#e4ebef] shadow-xs">
          <div className="flex items-center gap-4 pb-6 border-b border-[#f0f4f6]">
            <div className="w-16 h-16 rounded-2xl bg-[#263b46] text-white flex items-center justify-center font-black text-2xl shadow-sm shrink-0">
              {formData.fullName?.[0]?.toUpperCase() || "O"}
            </div>
            <div>
              <h2 className="text-lg font-extrabold text-[#263b46]">
                {formData.fullName || "Pemilik Armada Trooper"}
              </h2>
              <p className="text-xs text-[#53636d] mt-0.5">{formData.email}</p>
              <div className="flex items-center gap-2 mt-2">
                <span className="px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  <LocalizedText text={"Mitra Terverifikasi"} />
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-[#e9f3f7] text-[#327691] text-[11px] font-bold">
                  <LocalizedText text={"Owner"} />
                </span>
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-4 text-xs">
            <div>
              <label className="block font-bold text-[#263b46] mb-1">
                <LocalizedText text={"Nama Lengkap Pemilik"} />
              </label>
              <LocalizedInput
                type="text"
                required
                value={formData.fullName}
                onChange={(e) => setFormData({ ...formData, fullName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] focus:outline-none focus:border-[#327691] font-medium"
                placeholder="Nama pemilik resmi"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block font-bold text-[#263b46] mb-1">
                  <LocalizedText text={"Nama PO / Paguyuban Armada (Opsional)"} />
                </label>
                <LocalizedInput
                  type="text"
                  value={formData.poName}
                  onChange={(e) => setFormData({ ...formData, poName: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] focus:outline-none focus:border-[#327691] font-medium"
                  placeholder="Contoh: PO Ijen Adventure"
                />
              </div>

              <div>
                <label className="block font-bold text-[#263b46] mb-1">
                  <LocalizedText text={"Nomor WhatsApp & Hotline Kantor (cth: 62812345678)"} />
                </label>
                <input
                  type="tel"
                  required
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] focus:outline-none focus:border-[#327691] font-medium"
                  placeholder="62812345678"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Data Rekening Bank Default */}
        <div className="p-6 rounded-2xl bg-white border border-[#e4ebef] shadow-xs">
          <div className="flex items-center gap-2 pb-4 border-b border-neutral-100">
            <Building2 size={20} className="text-[#327691]" />
            <h3 className="font-extrabold text-base text-[#263b46]">
              <LocalizedText text={"Rekening Bank Default (Pencairan Saldo)"} />
            </h3>
          </div>

          <div className="mt-5 space-y-4 text-xs">
            <div>
              <label htmlFor="owner-profile-bank" className="block font-bold text-[#263b46] mb-1">
                <LocalizedText text={"Nama Bank Tujuan"} />
              </label>
              <select
                id="owner-profile-bank"
                required={hasAccountData}
                value={formData.bankName}
                onChange={(e) => setFormData({ ...formData, bankName: e.target.value })}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] focus:outline-none focus:border-[#327691] font-medium bg-white"
              >
                <LocalizedOption value="" label={"Pilih bank"} />
                {initialData.bankName && !ownerBankNames.includes(initialData.bankName) && <option>{initialData.bankName}</option>}
                {ownerBankNames.map((bank) => <option key={bank}>{bank}</option>)}
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="owner-profile-account-number" className="block font-bold text-[#263b46] mb-1">
                  <LocalizedText text={"Nomor Rekening"} />
                </label>
                <LocalizedInput
                  id="owner-profile-account-number"
                  type="text"
                  inputMode="numeric"
                  pattern={ownerAccountNumberPattern}
                  maxLength={35}
                  required={hasAccountData}
                  value={formData.accountNumber}
                  onChange={(e) => setFormData({ ...formData, accountNumber: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] font-medium focus:outline-none focus:border-[#327691]"
                  placeholder="Masukkan nomor rekening"
                />
              </div>

              <div>
                <label htmlFor="owner-profile-account-holder" className="block font-bold text-[#263b46] mb-1">
                  <LocalizedText text={"Atas Nama Rekening (Sesuai Buku Tabungan)"} />
                </label>
                <LocalizedInput
                  id="owner-profile-account-holder"
                  type="text"
                  minLength={2}
                  maxLength={100}
                  required={hasAccountData}
                  value={formData.accountHolder}
                  onChange={(e) => setFormData({ ...formData, accountHolder: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] font-medium focus:outline-none focus:border-[#327691]"
                  placeholder="Nama sesuai rekening"
                />
              </div>
            </div>
          </div>
        </div>

        {canEditSiteSettings && (
          <div className="p-6 rounded-2xl bg-white border border-[#e4ebef] shadow-xs">
            <div className="flex items-center gap-2 pb-4 border-b border-neutral-100">
              <Globe size={20} className="text-[#327691]" />
              <div>
                <h3 className="font-extrabold text-base text-[#263b46]">
                  <LocalizedText text={"Informasi Kontak & Rekening Footer Website (Realtime)"} />
                </h3>
                <p className="text-xs text-[#697780] mt-0.5">
                  <LocalizedText text={"Data yang diubah di sini langsung tampil secara realtime pada footer seluruh halaman website."} />
                </p>
              </div>
            </div>

            <div className="mt-5 space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#263b46] mb-1">
                    <LocalizedText text={"Rekening BRI Resmi Footer (cth: 000000)"} />
                  </label>
                  <input
                    type="text"
                    value={formData.briAccount || ""}
                    onChange={(e) => setFormData({ ...formData, briAccount: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] font-medium focus:outline-none focus:border-[#327691]"
                    placeholder="000000"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#263b46] mb-1">
                    <LocalizedText text={"Rekening BCA Resmi Footer (cth: 000000)"} />
                  </label>
                  <input
                    type="text"
                    value={formData.bcaAccount || ""}
                    onChange={(e) => setFormData({ ...formData, bcaAccount: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] font-medium focus:outline-none focus:border-[#327691]"
                    placeholder="000000"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-bold text-[#263b46] mb-1">
                    <LocalizedText text={"Email Kontak Resmi (cth: info@kulinosewatroper.com)"} />
                  </label>
                  <LocalizedInput
                    type="email"
                    value={formData.businessEmail || ""}
                    onChange={(e) => setFormData({ ...formData, businessEmail: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] font-medium focus:outline-none focus:border-[#327691]"
                    placeholder="info@kulinosewatroper.com"
                  />
                </div>

                <div>
                  <label className="block font-bold text-[#263b46] mb-1">
                    <LocalizedText text={"Developer Credit Footer (cth: candra)"} />
                  </label>
                  <LocalizedInput
                    type="text"
                    value={formData.developerCredit || ""}
                    onChange={(e) => setFormData({ ...formData, developerCredit: e.target.value })}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#ccd8de] text-sm text-[#263b46] font-medium focus:outline-none focus:border-[#327691]"
                    placeholder="candra"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={isSaving}
            className="px-6 py-2.5 rounded-xl bg-[#327691] hover:bg-[#2c6881] disabled:opacity-50 text-white font-bold text-xs sm:text-sm shadow-xs transition cursor-pointer flex items-center gap-2 shrink-0 ml-3"
          >
            {isSaving ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                <span><LocalizedText text={"Menyimpan..."} /></span>
              </>
            ) : (
              <span><LocalizedText text={"Simpan Perubahan"} /></span>
            )}
          </button>
        </div>
      </form>
    </div>
  );
}
