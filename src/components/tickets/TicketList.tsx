"use client";

import Link from "next/link";
import { AlertCircle, MessageSquareText, RefreshCw, Ticket } from "lucide-react";
import {
  formatWibDateTime,
  getTicketCategoryLabel,
  getTicketPriorityBadge,
  getTicketStatusBadge,
  resolveCircuitDisplayName,
  TICKET_STATUS_TABS,
  type TicketDto,
  type TicketFilterTab,
} from "./types";

export interface TicketListProps {
  tickets: TicketDto[];
  activeStatus: TicketFilterTab;
  loading: boolean;
  errorMessage: string | null;
  sessionExpired: boolean;
  onStatusChange: (status: TicketFilterTab) => void;
  onRetry: () => void;
}

export function TicketList({
  tickets,
  activeStatus,
  loading,
  errorMessage,
  sessionExpired,
  onStatusChange,
  onRetry,
}: TicketListProps) {
  const filteredTickets =
    activeStatus === "ALL"
      ? tickets
      : tickets.filter((ticket) => ticket.status === activeStatus);

  return (
    <section
      aria-label="Daftar Tiket Kendala Customer"
      className="min-w-0 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="font-heading text-[24px] font-bold leading-tight text-[#12264A]">
            Tiket Kendala &amp; Dukungan NOC
          </h1>
          <p className="text-[14px] text-[#4E5D73]">
            Daftar laporan gangguan koneksi dan catatan penanganan dari tim NOC
            Passnet.
          </p>
        </div>

        <button
          type="button"
          onClick={onRetry}
          disabled={loading}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[#D7E0EC] bg-white px-3 py-2 text-[14px] font-semibold text-[#2155A4] transition-colors hover:bg-[#EBF2FC] hover:text-[#12264A] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <RefreshCw
            className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Segarkan</span>
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Filter Status Tiket"
        className="mt-5 flex flex-wrap gap-1 border-b border-[#D7E0EC]"
      >
        {TICKET_STATUS_TABS.map((tab) => {
          const isSelected = activeStatus === tab.value;
          const count =
            tab.value === "ALL"
              ? tickets.length
              : tickets.filter((t) => t.status === tab.value).length;

          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => onStatusChange(tab.value)}
              className={`inline-flex min-h-11 items-center gap-2 border-b-2 px-3 py-2 text-[14px] transition-colors ${
                isSelected
                  ? "border-[#2155A4] font-semibold text-[#12264A]"
                  : "border-transparent font-medium text-[#4E5D73] hover:text-[#12264A]"
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`rounded-[4px] px-1.5 py-0.5 text-[12px] font-semibold ${
                  isSelected
                    ? "bg-[#EBF2FC] text-[#2155A4]"
                    : "bg-[#EDF2F8] text-[#4E5D73]"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-4">
        {loading ? (
          <div
            role="status"
            aria-live="polite"
            className="flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-[#F4F7FB] p-6 text-center"
          >
            <RefreshCw
              className="h-6 w-6 animate-spin text-[#2155A4]"
              aria-hidden="true"
            />
            <p className="text-[14px] font-semibold text-[#12264A]">
              Memuat daftar tiket kendala...
            </p>
          </div>
        ) : sessionExpired ? (
          <div
            role="alert"
            className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-[6px] border border-[#B4232C] bg-[#FDEEEF] p-6 text-center"
          >
            <AlertCircle
              className="h-7 w-7 text-[#B4232C]"
              aria-hidden="true"
            />
            <div className="max-w-md space-y-1">
              <p className="font-heading text-[18px] font-bold text-[#12264A]">
                Sesi Portal Berakhir
              </p>
              <p className="text-[14px] text-[#4E5D73]">
                Sesi login Anda telah kedaluwarsa. Silakan masuk kembali untuk
                melihat dan membuat tiket kendala.
              </p>
            </div>
            <Link
              href="/login"
              className="inline-flex min-h-11 items-center justify-center rounded-[6px] bg-[#19376D] px-5 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A]"
            >
              Masuk Kembali
            </Link>
          </div>
        ) : errorMessage ? (
          <div
            role="alert"
            className="flex min-h-[240px] flex-col items-center justify-center gap-3 rounded-[6px] border border-[#B4232C] bg-[#FDEEEF] p-6 text-center"
          >
            <AlertCircle
              className="h-7 w-7 text-[#B4232C]"
              aria-hidden="true"
            />
            <div className="max-w-md space-y-1">
              <p className="font-heading text-[18px] font-bold text-[#12264A]">
                Gagal Muat
              </p>
              <p className="text-[14px] text-[#4E5D73]">{errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A]"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              <span>Muat Ulang</span>
            </button>
          </div>
        ) : filteredTickets.length === 0 ? (
          <div className="flex min-h-[240px] flex-col items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-[#F4F7FB] p-6 text-center">
            <Ticket className="h-7 w-7 text-[#4E5D73]" aria-hidden="true" />
            <p className="font-heading text-[18px] font-bold text-[#12264A]">
              Belum ada tiket kendala
            </p>
            <p className="max-w-md text-[14px] text-[#4E5D73]">
              {activeStatus === "ALL"
                ? "Gunakan panel di samping untuk melaporkan gangguan link atau kendala grafik MRTG ke tim NOC Passnet."
                : "Tidak ada tiket pada filter status ini. Pilih tab Semua untuk melihat seluruh tiket."}
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-[#E4EBF4]">
            {filteredTickets.map((ticket) => {
              const statusVisual = getTicketStatusBadge(ticket.status);
              const priorityVisual = getTicketPriorityBadge(ticket.priority);
              const circuitLabel = ticket.circuit
                ? `${resolveCircuitDisplayName(ticket.circuit)} (ID #${ticket.circuit.cactiGraphId})`
                : "Umum / Semua Link";

              return (
                <li key={ticket.id} className="py-5 first:pt-2 last:pb-2">
                  <article className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[14px] font-bold text-[#2155A4]">
                          #{ticket.ticketCode}
                        </span>
                        <span className="text-[12px] font-semibold text-[#4E5D73]">
                          {circuitLabel}
                        </span>
                        <span
                          className={`rounded-[4px] px-2 py-0.5 text-[12px] font-semibold ${priorityVisual.pillClass}`}
                        >
                          {priorityVisual.label}
                        </span>
                      </div>

                      <span
                        className={`rounded-[4px] px-2.5 py-0.5 text-[12px] font-semibold ${statusVisual.pillClass}`}
                      >
                        {statusVisual.label}
                      </span>
                    </div>

                    <h2 className="font-heading text-[18px] font-bold leading-snug text-[#12264A]">
                      {ticket.subject}
                    </h2>

                    <p className="whitespace-pre-line text-[14px] leading-relaxed text-[#4E5D73]">
                      {ticket.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[#4E5D73]">
                      <span>
                        Kategori:{" "}
                        <strong className="font-semibold text-[#12264A]">
                          {getTicketCategoryLabel(ticket.category)}
                        </strong>
                      </span>
                      <span>
                        PIC:{" "}
                        <strong className="font-mono font-semibold text-[#12264A]">
                          {ticket.picContact}
                        </strong>
                      </span>
                      <span>Dibuat: {formatWibDateTime(ticket.createdAt)}</span>
                      {ticket.resolvedAt ? (
                        <span>
                          Selesai: {formatWibDateTime(ticket.resolvedAt)}
                        </span>
                      ) : null}
                    </div>

                    {ticket.replies.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {ticket.replies.map((reply) => (
                          <div
                            key={reply.id}
                            className="rounded-r-[6px] border-l-2 border-l-[#2155A4] bg-[#EBF2FC] px-3.5 py-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-[#2155A4]">
                                <MessageSquareText
                                  className="h-3.5 w-3.5 shrink-0"
                                  aria-hidden="true"
                                />
                                <span>Balasan NOC Passnet</span>
                                <span className="text-[#12264A]">
                                  ({reply.authorName})
                                </span>
                              </span>
                              <span className="text-[#4E5D73]">
                                {formatWibDateTime(reply.createdAt)}
                              </span>
                            </div>
                            <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-[#12264A]">
                              {reply.message}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
