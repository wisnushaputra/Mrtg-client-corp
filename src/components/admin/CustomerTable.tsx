"use client";

import { useState } from "react";
import { Pencil, RefreshCw, Search, ShieldCheck, ShieldOff } from "lucide-react";
import {
  type AdminCustomerDto,
  adminCustomerUpdateResponseSchema,
  apiErrorEnvelopeSchema,
  resolveAdminCustomerName,
} from "./types";

export interface CustomerTableProps {
  customers: AdminCustomerDto[];
  selectedCustomerId: string | null;
  searchQuery: string;
  loading: boolean;
  errorMessage: string | null;
  onSearchChange: (value: string) => void;
  onSelectCustomer: (customerId: string) => void;
  onCustomerUpdated: (updated: AdminCustomerDto) => void;
  onRetry: () => void;
  onSessionExpired: () => void;
}

function CustomerProfileEditor({
  companyDraft,
  picNameDraft,
  picPhoneDraft,
  isSaving,
  touchFriendly = false,
  onCompanyChange,
  onPicNameChange,
  onPicPhoneChange,
  onSave,
  onCancel,
}: {
  companyDraft: string;
  picNameDraft: string;
  picPhoneDraft: string;
  isSaving: boolean;
  touchFriendly?: boolean;
  onCompanyChange: (value: string) => void;
  onPicNameChange: (value: string) => void;
  onPicPhoneChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const inputHeightClass = touchFriendly ? "min-h-11 py-2" : "py-1.5";
  const btnHeightClass = touchFriendly ? "min-h-11 px-3.5 py-2" : "px-3 py-1.5";

  return (
    <div className="space-y-2">
      <input
        type="text"
        value={companyDraft}
        onChange={(e) => onCompanyChange(e.target.value)}
        placeholder="Nama Perusahaan"
        aria-label="Nama Perusahaan"
        className={`w-full rounded-[6px] border border-[#7A8CA5] bg-white px-2.5 text-[13px] text-[#12264A] ${inputHeightClass}`}
      />
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <input
          type="text"
          value={picNameDraft}
          onChange={(e) => onPicNameChange(e.target.value)}
          placeholder="Nama PIC"
          aria-label="Nama PIC"
          className={`w-full rounded-[6px] border border-[#7A8CA5] bg-white px-2.5 text-[13px] text-[#12264A] ${inputHeightClass}`}
        />
        <input
          type="text"
          value={picPhoneDraft}
          onChange={(e) => onPicPhoneChange(e.target.value)}
          placeholder="Nomor HP PIC"
          aria-label="Nomor HP PIC"
          className={`w-full rounded-[6px] border border-[#7A8CA5] bg-white px-2.5 text-[13px] text-[#12264A] ${inputHeightClass}`}
        />
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={isSaving}
          onClick={onSave}
          className={`rounded-[6px] bg-[#19376D] text-[12px] font-semibold text-white hover:bg-[#12264A] disabled:opacity-60 ${btnHeightClass}`}
        >
          {isSaving ? "Menyimpan..." : "Simpan Profil"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className={`rounded-[6px] border border-[#D7E0EC] bg-white text-[12px] font-semibold text-[#4E5D73] ${btnHeightClass}`}
        >
          Batal
        </button>
      </div>
    </div>
  );
}

export function CustomerTable({
  customers,
  selectedCustomerId,
  searchQuery,
  loading,
  errorMessage,
  onSearchChange,
  onSelectCustomer,
  onCustomerUpdated,
  onRetry,
  onSessionExpired,
}: CustomerTableProps) {
  const [editingTarget, setEditingTarget] = useState<{
    id: string;
    surface: "desktop" | "mobile";
  } | null>(null);
  const [companyDraft, setCompanyDraft] = useState("");
  const [picNameDraft, setPicNameDraft] = useState("");
  const [picPhoneDraft, setPicPhoneDraft] = useState("");
  const [savingCustomerId, setSavingCustomerId] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredCustomers = normalizedQuery
    ? customers.filter((customer) => {
        const haystack = [
          customer.cactiUsername,
          customer.companyName ?? "",
          customer.picName ?? "",
          customer.picPhone ?? "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      })
    : customers;

  function beginEditCustomer(
    customer: AdminCustomerDto,
    surface: "desktop" | "mobile"
  ) {
    setMutationError(null);
    setEditingTarget({ id: customer.id, surface });
    setCompanyDraft(customer.companyName ?? "");
    setPicNameDraft(customer.picName ?? "");
    setPicPhoneDraft(customer.picPhone ?? "");
  }

  async function patchCustomer(
    customer: AdminCustomerDto,
    body: {
      companyName?: string | null;
      picName?: string | null;
      picPhone?: string | null;
      isActive?: boolean;
    }
  ) {
    setSavingCustomerId(customer.id);
    setMutationError(null);

    try {
      const response = await fetch(`/api/admin/customers/${customer.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setMutationError(
          (parsedError.success && parsedError.data.error.message) ||
            "Gagal memperbarui profil customer."
        );
        return;
      }

      const parsed = adminCustomerUpdateResponseSchema.safeParse(payload);
      if (!parsed.success) {
        setMutationError("Format respons pembaruan customer tidak valid.");
        return;
      }

      onCustomerUpdated({
        ...customer,
        companyName: parsed.data.data.companyName,
        picName: parsed.data.data.picName,
        picPhone: parsed.data.data.picPhone,
        isActive: parsed.data.data.isActive,
      });
      setEditingTarget(null);
    } catch {
      setMutationError("Tidak dapat terhubung ke server saat menyimpan customer.");
    } finally {
      setSavingCustomerId(null);
    }
  }

  return (
    <section
      aria-label="Daftar Akun Customer Tersinkron Cacti"
      className="min-w-0 rounded-[8px] border border-[#D7E0EC] bg-white"
    >
      <div className="flex flex-col gap-3 border-b border-[#D7E0EC] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
            Customer Tersinkron Cacti
          </h2>
          <p className="mt-0.5 text-[12px] text-[#4E5D73]">
            Pilih customer untuk mengelola alias circuit, target SLA, dan
            threshold alert.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[220px] flex-1 sm:w-64 sm:flex-none">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#4E5D73]"
              aria-hidden="true"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(event) => onSearchChange(event.target.value)}
              placeholder="Cari username Cacti atau PT..."
              aria-label="Cari customer"
              className="min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white pl-9 pr-3 text-[14px] text-[#12264A] placeholder:text-[#7A8CA5] focus:border-[#2155A4] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={onRetry}
            disabled={loading}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[#D7E0EC] bg-white px-3 py-2 text-[14px] font-semibold text-[#2155A4] transition-colors hover:bg-[#EBF2FC] hover:text-[#12264A] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Segarkan</span>
          </button>
        </div>
      </div>

      {mutationError ? (
        <div
          role="alert"
          className="border-b border-[#B4232C] bg-[#FDEEEF] px-4 py-2.5 text-[13px] font-medium text-[#B4232C]"
        >
          {mutationError}
        </div>
      ) : null}

      {loading ? (
        <div className="p-8 text-center text-[14px] font-medium text-[#4E5D73]">
          Memuat daftar customer Cacti...
        </div>
      ) : errorMessage ? (
        <div role="alert" className="space-y-3 p-6 text-center">
          <p className="text-[14px] font-semibold text-[#B4232C]">
            {errorMessage}
          </p>
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#B4232C] bg-white px-4 py-2 text-[14px] font-semibold text-[#B4232C] hover:bg-[#FDEEEF]"
          >
            Muat Ulang
          </button>
        </div>
      ) : filteredCustomers.length === 0 ? (
        <div className="p-8 text-center">
          <p className="text-[14px] font-semibold text-[#12264A]">
            Belum ada customer yang sesuai
          </p>
          <p className="mt-1 text-[12px] text-[#4E5D73]">
            Akun customer akan tersinkron otomatis saat customer masuk pertama
            kali memakai akun Cacti mereka.
          </p>
        </div>
      ) : (
        <>
          {/* Desktop hairline table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#D7E0EC] bg-[#F4F7FB] text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                  <th scope="col" className="px-4 py-3">
                    Username Cacti
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Perusahaan &amp; PIC
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Circuit
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF4]">
                {filteredCustomers.map((customer) => {
                  const isSelected = customer.id === selectedCustomerId;
                  const isEditing =
                    editingTarget?.id === customer.id &&
                    editingTarget.surface === "desktop";
                  const isSaving = savingCustomerId === customer.id;
                  const downCount = customer.circuits.filter(
                    (c) => c.threshold?.currentState === "DOWN"
                  ).length;

                  return (
                    <tr
                      key={customer.id}
                      className={
                        isSelected
                          ? "bg-[#EBF2FC]"
                          : "transition-colors hover:bg-[#F4F7FB]"
                      }
                    >
                      <td className="px-4 py-3.5 align-top">
                        <p className="font-mono font-semibold text-[#12264A]">
                          {customer.cactiUsername}
                        </p>
                        <p className="mt-0.5 text-[12px] text-[#4E5D73]">
                          {customer._count.tickets} tiket
                        </p>
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        {isEditing ? (
                          <CustomerProfileEditor
                            companyDraft={companyDraft}
                            picNameDraft={picNameDraft}
                            picPhoneDraft={picPhoneDraft}
                            isSaving={isSaving}
                            onCompanyChange={setCompanyDraft}
                            onPicNameChange={setPicNameDraft}
                            onPicPhoneChange={setPicPhoneDraft}
                            onSave={() =>
                              patchCustomer(customer, {
                                companyName: companyDraft.trim() || null,
                                picName: picNameDraft.trim() || null,
                                picPhone: picPhoneDraft.trim() || null,
                              })
                            }
                            onCancel={() => setEditingTarget(null)}
                          />
                        ) : (
                          <div>
                            <p className="font-semibold text-[#12264A]">
                              {resolveAdminCustomerName(customer)}
                            </p>
                            <p className="mt-0.5 text-[12px] text-[#4E5D73]">
                              {customer.picName || "PIC belum diisi"}
                              {customer.picPhone
                                ? ` (${customer.picPhone})`
                                : ""}
                            </p>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5 text-right align-top">
                        <span className="font-mono font-semibold text-[#12264A]">
                          {customer.circuits.length}
                        </span>
                        {downCount > 0 ? (
                          <p className="mt-0.5 text-[12px] font-semibold text-[#B4232C]">
                            {downCount} DOWN
                          </p>
                        ) : null}
                      </td>

                      <td className="px-4 py-3.5 align-top">
                        <span
                          className={`inline-flex items-center rounded-[4px] px-2 py-0.5 text-[12px] font-semibold ${
                            customer.isActive
                              ? "bg-[#EAF6F1] text-[#1B6B4F]"
                              : "bg-[#FDEEEF] text-[#B4232C]"
                          }`}
                        >
                          {customer.isActive ? "Aktif" : "Nonaktif"}
                        </span>
                      </td>

                      <td className="px-4 py-3.5 text-right align-top">
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onSelectCustomer(customer.id)}
                            className={`rounded-[6px] px-3 py-1.5 text-[12px] font-semibold transition-colors ${
                              isSelected
                                ? "bg-[#19376D] text-white"
                                : "border border-[#2155A4] bg-white text-[#2155A4] hover:bg-[#EBF2FC]"
                            }`}
                          >
                            Kelola Circuit
                          </button>

                          {!isEditing ? (
                            <button
                              type="button"
                              onClick={() =>
                                beginEditCustomer(customer, "desktop")
                              }
                              aria-label={`Edit profil ${customer.cactiUsername}`}
                              className="inline-flex items-center gap-1 rounded-[6px] border border-[#D7E0EC] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#12264A] hover:bg-[#EDF2F8]"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit</span>
                            </button>
                          ) : null}

                          <button
                            type="button"
                            disabled={isSaving}
                            onClick={() =>
                              patchCustomer(customer, {
                                isActive: !customer.isActive,
                              })
                            }
                            aria-label={
                              customer.isActive
                                ? `Nonaktifkan ${customer.cactiUsername}`
                                : `Aktifkan ${customer.cactiUsername}`
                            }
                            className="inline-flex items-center gap-1 rounded-[6px] border border-[#D7E0EC] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#4E5D73] hover:bg-[#EDF2F8] disabled:opacity-60"
                          >
                            {customer.isActive ? (
                              <ShieldOff
                                className="h-3.5 w-3.5 text-[#B4232C]"
                                aria-hidden="true"
                              />
                            ) : (
                              <ShieldCheck
                                className="h-3.5 w-3.5 text-[#1B6B4F]"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {customer.isActive ? "Nonaktifkan" : "Aktifkan"}
                            </span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked cards (390px zero horizontal scroll) */}
          <div className="divide-y divide-[#E4EBF4] md:hidden">
            {filteredCustomers.map((customer) => {
              const isSelected = customer.id === selectedCustomerId;
              const isEditingMobile =
                editingTarget?.id === customer.id &&
                editingTarget.surface === "mobile";
              const isSaving = savingCustomerId === customer.id;

              return (
                <article
                  key={customer.id}
                  className={`space-y-2.5 p-4 ${
                    isSelected ? "bg-[#EBF2FC]" : "bg-white"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[12px] font-semibold text-[#2155A4]">
                        {customer.cactiUsername}
                      </p>
                      <h3 className="break-words text-[14px] font-bold text-[#12264A]">
                        {resolveAdminCustomerName(customer)}
                      </h3>
                      <p className="text-[12px] text-[#4E5D73]">
                        {customer.picName || "PIC belum diisi"}
                        {customer.picPhone ? ` (${customer.picPhone})` : ""}
                      </p>
                      <p className="text-[12px] text-[#4E5D73]">
                        {customer.circuits.length} circuit |{" "}
                        {customer._count.tickets} tiket
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-[4px] px-2 py-0.5 text-[12px] font-semibold ${
                        customer.isActive
                          ? "bg-[#EAF6F1] text-[#1B6B4F]"
                          : "bg-[#FDEEEF] text-[#B4232C]"
                      }`}
                    >
                      {customer.isActive ? "Aktif" : "Nonaktif"}
                    </span>
                  </div>

                  {isEditingMobile ? (
                    <CustomerProfileEditor
                      companyDraft={companyDraft}
                      picNameDraft={picNameDraft}
                      picPhoneDraft={picPhoneDraft}
                      isSaving={isSaving}
                      touchFriendly
                      onCompanyChange={setCompanyDraft}
                      onPicNameChange={setPicNameDraft}
                      onPicPhoneChange={setPicPhoneDraft}
                      onSave={() =>
                        patchCustomer(customer, {
                          companyName: companyDraft.trim() || null,
                          picName: picNameDraft.trim() || null,
                          picPhone: picPhoneDraft.trim() || null,
                        })
                      }
                      onCancel={() => setEditingTarget(null)}
                    />
                  ) : null}

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectCustomer(customer.id)}
                      className={`min-h-11 flex-1 rounded-[6px] px-3 py-2 text-[14px] font-semibold ${
                        isSelected
                          ? "bg-[#19376D] text-white"
                          : "border border-[#2155A4] bg-white text-[#2155A4]"
                      }`}
                    >
                      Kelola Circuit
                    </button>
                    {!isEditingMobile ? (
                      <button
                        type="button"
                        onClick={() => beginEditCustomer(customer, "mobile")}
                        aria-label={`Edit profil ${customer.cactiUsername}`}
                        className="inline-flex min-h-11 items-center justify-center gap-1 rounded-[6px] border border-[#D7E0EC] bg-white px-3 py-2 text-[14px] font-semibold text-[#12264A] hover:bg-[#EDF2F8]"
                      >
                        <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Edit</span>
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() =>
                        patchCustomer(customer, { isActive: !customer.isActive })
                      }
                      aria-label={
                        customer.isActive
                          ? `Nonaktifkan ${customer.cactiUsername}`
                          : `Aktifkan ${customer.cactiUsername}`
                      }
                      className="min-h-11 rounded-[6px] border border-[#D7E0EC] bg-white px-3 py-2 text-[14px] font-semibold text-[#4E5D73]"
                    >
                      {customer.isActive ? "Nonaktifkan" : "Aktifkan"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}
