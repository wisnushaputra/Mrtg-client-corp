"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, Send } from "lucide-react";
import {
  apiErrorEnvelopeSchema,
  createTicketFormSchema,
  type CustomerCircuitDto,
  resolveCircuitDisplayName,
  TICKET_CATEGORY_OPTIONS,
  type TicketCategoryValue,
  ticketDetailApiResponseSchema,
  type TicketDto,
  type TicketPriorityValue,
} from "./types";

export interface CreateTicketFormProps {
  circuits: CustomerCircuitDto[];
  circuitsLoading: boolean;
  initialCircuitId?: string;
  sessionExpired: boolean;
  onTicketCreated: (ticket: TicketDto) => void;
  onSessionExpired: () => void;
}

export function CreateTicketForm({
  circuits,
  circuitsLoading,
  initialCircuitId,
  sessionExpired,
  onTicketCreated,
  onSessionExpired,
}: CreateTicketFormProps) {
  const [circuitId, setCircuitId] = useState<string>("");
  const [hasUserChangedCircuit, setHasUserChangedCircuit] = useState(false);
  const [category, setCategory] = useState<TicketCategoryValue>("LINK_DOWN");
  const [priority, setPriority] = useState<TicketPriorityValue>("NORMAL");
  const [subject, setSubject] = useState("");
  const [picContact, setPicContact] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!initialCircuitId || hasUserChangedCircuit) {
      return;
    }
    const matched = circuits.some((c) => c.id === initialCircuitId);
    if (matched) {
      setCircuitId(initialCircuitId);
    }
  }, [circuits, initialCircuitId, hasUserChangedCircuit]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmitting || sessionExpired) {
      return;
    }

    setErrorMessage(null);
    setSuccessMessage(null);

    const parsed = createTicketFormSchema.safeParse({
      circuitId: circuitId.trim() ? circuitId.trim() : undefined,
      category,
      priority,
      subject,
      picContact,
      description,
    });

    if (!parsed.success) {
      setErrorMessage(
        parsed.error.issues[0]?.message ??
          "Data tiket belum lengkap atau tidak valid."
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const payloadBody = {
        ...(parsed.data.circuitId ? { circuitId: parsed.data.circuitId } : {}),
        category: parsed.data.category,
        priority: parsed.data.priority,
        subject: parsed.data.subject,
        picContact: parsed.data.picContact,
        description: parsed.data.description,
      };

      const response = await fetch("/api/tickets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payloadBody),
      });

      const json = await response.json().catch(() => null);

      if (!response.ok) {
        const parsedError = apiErrorEnvelopeSchema.safeParse(json);
        const code = parsedError.success
          ? parsedError.data.error.code
          : undefined;
        if (
          response.status === 401 ||
          code === "UNAUTHORIZED" ||
          code === "CACTI_SESSION_EXPIRED"
        ) {
          onSessionExpired();
          setErrorMessage("Sesi login Anda telah berakhir. Silakan masuk kembali.");
          return;
        }
        setErrorMessage(
          (parsedError.success && parsedError.data.error.message) ||
            "Gagal mengirim tiket ke NOC Passnet. Silakan coba lagi."
        );
        return;
      }

      const parsedTicket = ticketDetailApiResponseSchema.safeParse(json);
      if (!parsedTicket.success) {
        setErrorMessage("Respons server tidak valid saat membuat tiket.");
        return;
      }

      onTicketCreated(parsedTicket.data.data);

      setSubject("");
      setPicContact("");
      setDescription("");
      setCategory("LINK_DOWN");
      setPriority("NORMAL");
      setHasUserChangedCircuit(false);
      setCircuitId(
        initialCircuitId && circuits.some((c) => c.id === initialCircuitId)
          ? initialCircuitId
          : ""
      );
      setSuccessMessage(
        `Tiket #${parsedTicket.data.data.ticketCode} berhasil dikirim ke tim NOC Passnet.`
      );
    } catch {
      setErrorMessage(
        "Tidak dapat terhubung ke server portal. Periksa koneksi internet Anda."
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <aside
      aria-label="Buat Tiket Kendala Baru"
      className="min-w-0 border-t border-[#D7E0EC] bg-[#EDF2F8] p-5 sm:p-6 lg:border-t-0 lg:border-l"
    >
      <div className="space-y-1">
        <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
          Buat Tiket Kendala Baru
        </h2>
        <p className="text-[14px] text-[#4E5D73]">
          Sampaikan gangguan link atau permintaan pengecekan grafik langsung ke
          antrean NOC Passnet.
        </p>
      </div>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-[6px] border border-[#B4232C] bg-[#FDEEEF] p-3 text-[14px] text-[#B4232C]"
        >
          <AlertCircle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{errorMessage}</span>
        </div>
      ) : null}

      {successMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-start gap-2 rounded-[6px] border border-[#1B6B4F] bg-[#EAF6F1] p-3 text-[14px] text-[#1B6B4F]"
        >
          <CheckCircle2
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>{successMessage}</span>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
        <div>
          <label
            htmlFor="ticket-circuit"
            className="block text-[14px] font-semibold text-[#12264A]"
          >
            Link / Circuit Terkait
          </label>
          <select
            id="ticket-circuit"
            name="circuitId"
            value={circuitId}
            disabled={circuitsLoading || isSubmitting || sessionExpired}
            onChange={(event) => {
              setHasUserChangedCircuit(true);
              setCircuitId(event.target.value);
            }}
            className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          >
            <option value="">
              {circuitsLoading
                ? "Memuat daftar circuit..."
                : "Umum (Tidak terkait link tertentu)"}
            </option>
            {circuits.map((circuit) => (
              <option key={circuit.id} value={circuit.id}>
                {resolveCircuitDisplayName(circuit)} (ID #{circuit.cactiGraphId})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="ticket-category"
            className="block text-[14px] font-semibold text-[#12264A]"
          >
            Kategori Kendala
          </label>
          <select
            id="ticket-category"
            name="category"
            value={category}
            disabled={isSubmitting || sessionExpired}
            onChange={(event) =>
              setCategory(event.target.value as TicketCategoryValue)
            }
            className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          >
            {TICKET_CATEGORY_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <span className="block text-[14px] font-semibold text-[#12264A]">
            Tingkat Prioritas
          </span>
          <div
            role="group"
            aria-label="Tingkat Prioritas"
            className="mt-1.5 grid grid-cols-2 gap-2"
          >
            <button
              type="button"
              aria-pressed={priority === "NORMAL"}
              disabled={isSubmitting || sessionExpired}
              onClick={() => setPriority("NORMAL")}
              className={`inline-flex min-h-11 items-center justify-center rounded-[6px] border px-3 py-2 text-[14px] transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                priority === "NORMAL"
                  ? "border-[#19376D] bg-[#19376D] font-semibold text-white"
                  : "border-[#7A8CA5] bg-white font-medium text-[#12264A] hover:bg-[#EBF2FC]"
              }`}
            >
              Normal
            </button>
            <button
              type="button"
              aria-pressed={priority === "URGENT"}
              disabled={isSubmitting || sessionExpired}
              onClick={() => setPriority("URGENT")}
              className={`inline-flex min-h-11 items-center justify-center rounded-[6px] border px-3 py-2 text-[14px] transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                priority === "URGENT"
                  ? "border-[#B4232C] bg-[#B4232C] font-semibold text-white"
                  : "border-[#7A8CA5] bg-white font-medium text-[#12264A] hover:bg-[#FDEEEF]"
              }`}
            >
              Mendesak (Down)
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="ticket-subject"
            className="block text-[14px] font-semibold text-[#12264A]"
          >
            Judul Singkat Kendala
          </label>
          <input
            id="ticket-subject"
            name="subject"
            type="text"
            value={subject}
            disabled={isSubmitting || sessionExpired}
            onChange={(event) => setSubject(event.target.value)}
            placeholder="Contoh: Koneksi link utama putus total"
            className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] placeholder:text-[#4E5D73] focus:border-[#2155A4] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="ticket-pic"
            className="block text-[14px] font-semibold text-[#12264A]"
          >
            Nomor PIC / Kontak Lapangan
          </label>
          <input
            id="ticket-pic"
            name="picContact"
            type="text"
            value={picContact}
            disabled={isSubmitting || sessionExpired}
            onChange={(event) => setPicContact(event.target.value)}
            placeholder="Contoh: 081234567890 (Budi IT)"
            className="mt-1.5 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] placeholder:text-[#4E5D73] focus:border-[#2155A4] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <div>
          <label
            htmlFor="ticket-description"
            className="block text-[14px] font-semibold text-[#12264A]"
          >
            Detail Kendala &amp; Kronologi
          </label>
          <textarea
            id="ticket-description"
            name="description"
            rows={4}
            value={description}
            disabled={isSubmitting || sessionExpired}
            onChange={(event) => setDescription(event.target.value)}
            placeholder="Jelaskan waktu mulai gangguan, kondisi indikator perangkat, atau hasil ping/traceroute."
            className="mt-1.5 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] placeholder:text-[#4E5D73] focus:border-[#2155A4] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>

        <button
          type="submit"
          disabled={isSubmitting || sessionExpired}
          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2.5 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <Send className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {isSubmitting ? "Mengirim Tiket..." : "Kirim Tiket ke NOC Passnet"}
          </span>
        </button>
      </form>
    </aside>
  );
}
