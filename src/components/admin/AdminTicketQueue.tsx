"use client";

import { useEffect, useState, type FormEvent } from "react";
import { MessageSquareText, RefreshCw, Send, Ticket } from "lucide-react";
import { z } from "zod";
import {
  type AdminTicketDto,
  adminTicketDetailApiResponseSchema,
  apiErrorEnvelopeSchema,
  formatWibDateTime,
  getTicketCategoryLabel,
  getTicketPriorityBadge,
  getTicketStatusBadge,
  resolveAdminCircuitName,
  resolveAdminCustomerName,
  TICKET_STATUS_TABS,
  type TicketFilterTab,
} from "./types";

export interface AdminTicketQueueProps {
  tickets: AdminTicketDto[];
  loading: boolean;
  errorMessage: string | null;
  onRefresh: () => void;
  onTicketUpdated: (updated: AdminTicketDto) => void;
  onSessionExpired: () => void;
}

const replyFormSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Balasan NOC tidak boleh kosong.")
    .max(2000, "Balasan maksimal 2000 karakter."),
  nextStatus: z.enum(["", "OPEN", "IN_PROGRESS", "RESOLVED"]),
});

function AdminTicketCard({
  ticket,
  onTicketUpdated,
  onSessionExpired,
}: {
  ticket: AdminTicketDto;
  onTicketUpdated: (updated: AdminTicketDto) => void;
  onSessionExpired: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [statusValue, setStatusValue] = useState<"OPEN" | "IN_PROGRESS" | "RESOLVED">(
    ticket.status
  );
  const [savingStatus, setSavingStatus] = useState(false);
  const [replyMessage, setReplyMessage] = useState("");
  const [nextStatus, setNextStatus] = useState<"" | "OPEN" | "IN_PROGRESS" | "RESOLVED">(
    ""
  );
  const [sendingReply, setSendingReply] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(
    null
  );

  useEffect(() => {
    setStatusValue(ticket.status);
  }, [ticket.status]);

  const statusBadge = getTicketStatusBadge(ticket.status);
  const priorityBadge = getTicketPriorityBadge(ticket.priority);

  async function handleStatusUpdate() {
    setSavingStatus(true);
    setNotice(null);

    try {
      const response = await fetch(`/api/admin/tickets/${ticket.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: statusValue }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setNotice({
          kind: "err",
          text:
            (parsedError.success && parsedError.data.error.message) ||
            "Gagal mengubah status tiket.",
        });
        return;
      }

      const parsed = adminTicketDetailApiResponseSchema.safeParse(payload);
      if (!parsed.success) {
        setNotice({ kind: "err", text: "Format respons tiket tidak valid." });
        return;
      }

      onTicketUpdated(parsed.data.data);
      setNotice({ kind: "ok", text: "Status tiket diperbarui." });
    } catch {
      setNotice({
        kind: "err",
        text: "Tidak dapat terhubung ke server saat mengubah status.",
      });
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleSendReply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);

    const parsed = replyFormSchema.safeParse({
      message: replyMessage,
      nextStatus,
    });
    if (!parsed.success) {
      setNotice({
        kind: "err",
        text: parsed.error.issues[0]?.message ?? "Balasan tidak valid.",
      });
      return;
    }

    setSendingReply(true);
    try {
      const response = await fetch(`/api/admin/tickets/${ticket.id}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: parsed.data.message,
          ...(parsed.data.nextStatus ? { nextStatus: parsed.data.nextStatus } : {}),
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setNotice({
          kind: "err",
          text:
            (parsedError.success && parsedError.data.error.message) ||
            "Gagal mengirim balasan NOC.",
        });
        return;
      }

      const okParsed = adminTicketDetailApiResponseSchema.safeParse(payload);
      if (!okParsed.success) {
        setNotice({ kind: "err", text: "Format respons balasan tidak valid." });
        return;
      }

      setReplyMessage("");
      setNextStatus("");
      setStatusValue(okParsed.data.data.status);
      onTicketUpdated(okParsed.data.data);
      setNotice({ kind: "ok", text: "Balasan NOC terkirim." });
    } catch {
      setNotice({
        kind: "err",
        text: "Tidak dapat terhubung ke server saat mengirim balasan.",
      });
    } finally {
      setSendingReply(false);
    }
  }

  return (
    <article className="space-y-3 rounded-[8px] border border-[#D7E0EC] bg-white p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[13px] font-bold text-[#2155A4]">
              {ticket.ticketCode}
            </span>
            <span
              className={`rounded-[4px] px-2 py-0.5 text-[12px] font-semibold ${statusBadge.pillClass}`}
            >
              {statusBadge.label}
            </span>
            <span
              className={`rounded-[4px] px-2 py-0.5 text-[12px] font-semibold ${priorityBadge.pillClass}`}
            >
              {priorityBadge.label}
            </span>
            <span className="rounded-[4px] bg-[#EDF2F8] px-2 py-0.5 text-[12px] font-medium text-[#4E5D73]">
              {getTicketCategoryLabel(ticket.category)}
            </span>
          </div>

          <h3 className="break-words font-heading text-[16px] font-bold text-[#12264A]">
            {ticket.subject}
          </h3>

          <p className="text-[13px] text-[#4E5D73]">
            Customer:{" "}
            <span className="font-semibold text-[#12264A]">
              {ticket.customer
                ? resolveAdminCustomerName(ticket.customer)
                : ticket.customerId}
            </span>
            {ticket.circuit ? (
              <span>
                {" "}
                | Circuit:{" "}
                <span className="font-medium text-[#12264A]">
                  {resolveAdminCircuitName(ticket.circuit)}
                </span>{" "}
                (#{ticket.circuit.cactiGraphId})
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-start gap-2 sm:items-end">
          <span className="font-mono text-[12px] text-[#4E5D73]">
            {formatWibDateTime(ticket.createdAt)}
          </span>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[#2155A4] bg-[#EBF2FC] px-3.5 py-2 text-[13px] font-semibold text-[#12264A] transition-colors hover:bg-[#2155A4] hover:text-white md:min-h-9"
          >
            <MessageSquareText className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{expanded ? "Tutup Panel" : "Tanggapi Tiket"}</span>
          </button>
        </div>
      </div>

      <p className="whitespace-pre-line text-[14px] text-[#12264A]">
        {ticket.description}
      </p>
      <p className="font-mono text-[12px] text-[#4E5D73]">
        Kontak PIC: {ticket.picContact}
      </p>

      {ticket.replies.length > 0 ? (
        <div className="space-y-2 border-t border-[#E4EBF4] pt-3">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
            Riwayat Balasan ({ticket.replies.length})
          </p>
          <ul className="space-y-2">
            {ticket.replies.map((reply) => (
              <li
                key={reply.id}
                className={`rounded-[6px] border px-3 py-2.5 text-[13px] ${
                  reply.authorRole === "ADMIN"
                    ? "border-[#2155A4]/30 bg-[#EBF2FC]"
                    : "border-[#D7E0EC] bg-[#F4F7FB]"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="font-semibold text-[#12264A]">
                    {reply.authorName} (
                    {reply.authorRole === "ADMIN" ? "NOC Passnet" : "Customer"})
                  </span>
                  <span className="font-mono text-[#4E5D73]">
                    {formatWibDateTime(reply.createdAt)}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-line text-[#12264A]">
                  {reply.message}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {expanded ? (
        <div className="space-y-4 rounded-[6px] border border-[#D7E0EC] bg-[#EDF2F8] p-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label
                htmlFor={`ticket-status-${ticket.id}`}
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Status Penanganan Tiket
              </label>
              <select
                id={`ticket-status-${ticket.id}`}
                value={statusValue}
                onChange={(e) =>
                  setStatusValue(
                    e.target.value as "OPEN" | "IN_PROGRESS" | "RESOLVED"
                  )
                }
                className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A]"
              >
                <option value="OPEN">Terbuka (OPEN)</option>
                <option value="IN_PROGRESS">Diproses NOC (IN_PROGRESS)</option>
                <option value="RESOLVED">Selesai (RESOLVED)</option>
              </select>
            </div>
            <button
              type="button"
              disabled={savingStatus}
              onClick={handleStatusUpdate}
              className="min-h-11 rounded-[6px] border border-[#19376D] bg-white px-4 py-2 text-[14px] font-semibold text-[#19376D] hover:bg-[#EBF2FC] disabled:opacity-60"
            >
              {savingStatus ? "Menyimpan..." : "Simpan Status"}
            </button>
          </div>

          <form onSubmit={handleSendReply} className="space-y-3 border-t border-[#D7E0EC] pt-3">
            <div>
              <label
                htmlFor={`reply-msg-${ticket.id}`}
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Balasan NOC
              </label>
              <textarea
                id={`reply-msg-${ticket.id}`}
                rows={3}
                value={replyMessage}
                onChange={(e) => setReplyMessage(e.target.value)}
                placeholder="Tulis progres investigasi atau hasil pengecekan link..."
                className="mt-1 w-full rounded-[6px] border border-[#7A8CA5] bg-white p-3 text-[14px] text-[#12264A]"
              />
            </div>

            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label
                  htmlFor={`next-status-${ticket.id}`}
                  className="block text-[12px] font-semibold text-[#12264A]"
                >
                  Ubah Status Setelah Balas
                </label>
                <select
                  id={`next-status-${ticket.id}`}
                  value={nextStatus}
                  onChange={(e) =>
                    setNextStatus(
                      e.target.value as "" | "OPEN" | "IN_PROGRESS" | "RESOLVED"
                    )
                  }
                  className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A]"
                >
                  <option value="">Biarkan status saat ini</option>
                  <option value="OPEN">Terbuka</option>
                  <option value="IN_PROGRESS">Diproses NOC</option>
                  <option value="RESOLVED">Selesai</option>
                </select>
              </div>

              <button
                type="submit"
                disabled={sendingReply}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A] disabled:opacity-60"
              >
                <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{sendingReply ? "Mengirim..." : "Kirim Balasan"}</span>
              </button>
            </div>
          </form>

          {notice ? (
            <p
              role={notice.kind === "err" ? "alert" : "status"}
              className={`text-[13px] font-medium ${
                notice.kind === "err" ? "text-[#B4232C]" : "text-[#1B6B4F]"
              }`}
            >
              {notice.text}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

export function AdminTicketQueue({
  tickets,
  loading,
  errorMessage,
  onRefresh,
  onTicketUpdated,
  onSessionExpired,
}: AdminTicketQueueProps) {
  const [activeStatus, setActiveStatus] = useState<TicketFilterTab>("ALL");

  const filteredTickets =
    activeStatus === "ALL"
      ? tickets
      : tickets.filter((t) => t.status === activeStatus);

  return (
    <section
      aria-label="Antrean Tiket Kendala NOC"
      className="space-y-4"
    >
      <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
              Antrean Tiket Kendala Customer
            </h2>
            <p className="mt-0.5 text-[12px] text-[#4E5D73]">
              Tanggapi laporan gangguan, perbarui status investigasi, dan catat
              penyelesaian NOC.
            </p>
          </div>

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[#D7E0EC] bg-white px-3 py-2 text-[14px] font-semibold text-[#2155A4] hover:bg-[#EBF2FC] disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>Segarkan Antrean</span>
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Filter Status Tiket Admin"
          className="mt-4 flex flex-wrap gap-1 border-b border-[#D7E0EC]"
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
                onClick={() => setActiveStatus(tab.value)}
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
      </div>

      {loading ? (
        <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-8 text-center text-[14px] font-semibold text-[#4E5D73]">
          Memuat antrean tiket NOC...
        </div>
      ) : errorMessage ? (
        <div
          role="alert"
          className="space-y-3 rounded-[8px] border border-[#B4232C] bg-[#FDEEEF] p-6 text-center"
        >
          <p className="text-[14px] font-semibold text-[#B4232C]">
            {errorMessage}
          </p>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#B4232C] bg-white px-4 py-2 text-[14px] font-semibold text-[#B4232C]"
          >
            Muat Ulang
          </button>
        </div>
      ) : filteredTickets.length === 0 ? (
        <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-8 text-center">
          <Ticket
            className="mx-auto h-7 w-7 text-[#7A8CA5]"
            aria-hidden="true"
          />
          <p className="mt-2 text-[14px] font-semibold text-[#12264A]">
            Tidak ada tiket pada filter ini
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredTickets.map((ticket) => (
            <AdminTicketCard
              key={ticket.id}
              ticket={ticket}
              onTicketUpdated={onTicketUpdated}
              onSessionExpired={onSessionExpired}
            />
          ))}
        </div>
      )}
    </section>
  );
}
