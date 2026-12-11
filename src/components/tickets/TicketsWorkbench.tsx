"use client";

import { useCallback, useEffect, useState } from "react";
import { CreateTicketForm } from "./CreateTicketForm";
import { TicketList } from "./TicketList";
import {
  apiErrorEnvelopeSchema,
  circuitsApiResponseSchema,
  type CustomerCircuitDto,
  type TicketDto,
  type TicketFilterTab,
  ticketsListApiResponseSchema,
} from "./types";

export interface TicketsWorkbenchProps {
  initialCircuitId?: string;
}

export function TicketsWorkbench({ initialCircuitId }: TicketsWorkbenchProps) {
  const [tickets, setTickets] = useState<TicketDto[]>([]);
  const [circuits, setCircuits] = useState<CustomerCircuitDto[]>([]);
  const [activeStatus, setActiveStatus] = useState<TicketFilterTab>("ALL");
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [circuitsLoading, setCircuitsLoading] = useState(true);
  const [ticketsError, setTicketsError] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  const loadTicketsAndCircuits = useCallback(async () => {
    setTicketsLoading(true);
    setCircuitsLoading(true);
    setTicketsError(null);

    try {
      const [ticketsRes, circuitsRes] = await Promise.all([
        fetch("/api/tickets"),
        fetch("/api/circuits").catch(() => null),
      ]);

      const ticketsPayload = await ticketsRes.json().catch(() => null);

      if (!ticketsRes.ok) {
        const parsedError = apiErrorEnvelopeSchema.safeParse(ticketsPayload);
        const code = parsedError.success
          ? parsedError.data.error.code
          : undefined;
        if (
          ticketsRes.status === 401 ||
          code === "UNAUTHORIZED" ||
          code === "CACTI_SESSION_EXPIRED"
        ) {
          setSessionExpired(true);
          setTickets([]);
          return;
        }
        setTicketsError(
          (parsedError.success && parsedError.data.error.message) ||
            "Daftar tiket kendala gagal dimuat."
        );
        return;
      }

      const parsedTickets =
        ticketsListApiResponseSchema.safeParse(ticketsPayload);
      if (!parsedTickets.success) {
        setTicketsError("Format data tiket dari server tidak valid.");
        return;
      }

      setSessionExpired(false);
      setTickets(parsedTickets.data.data);

      if (circuitsRes) {
        const circuitsPayload = await circuitsRes.json().catch(() => null);
        if (!circuitsRes.ok) {
          const parsedCircuitError =
            apiErrorEnvelopeSchema.safeParse(circuitsPayload);
          const circuitCode = parsedCircuitError.success
            ? parsedCircuitError.data.error.code
            : undefined;
          if (
            circuitsRes.status === 401 ||
            circuitCode === "UNAUTHORIZED" ||
            circuitCode === "CACTI_SESSION_EXPIRED"
          ) {
            setSessionExpired(true);
            return;
          }
        } else {
          const parsedCircuits =
            circuitsApiResponseSchema.safeParse(circuitsPayload);
          if (parsedCircuits.success) {
            setCircuits(parsedCircuits.data.data);
          }
        }
      }
    } catch {
      setTicketsError(
        "Tidak dapat terhubung ke server portal. Silakan muat ulang."
      );
    } finally {
      setTicketsLoading(false);
      setCircuitsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTicketsAndCircuits();
  }, [loadTicketsAndCircuits]);

  function handleTicketCreated(newTicket: TicketDto) {
    setTickets((prev) => [
      newTicket,
      ...prev.filter((item) => item.id !== newTicket.id),
    ]);
    setActiveStatus((prev) =>
      prev === "IN_PROGRESS" || prev === "RESOLVED" ? "ALL" : prev
    );
  }

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">
      <div className="overflow-hidden rounded-[8px] border border-[#D7E0EC] bg-white lg:grid lg:grid-cols-[1fr_480px]">
        <TicketList
          tickets={tickets}
          activeStatus={activeStatus}
          loading={ticketsLoading}
          errorMessage={ticketsError}
          sessionExpired={sessionExpired}
          onStatusChange={setActiveStatus}
          onRetry={loadTicketsAndCircuits}
        />

        <CreateTicketForm
          circuits={circuits}
          circuitsLoading={circuitsLoading}
          initialCircuitId={initialCircuitId}
          sessionExpired={sessionExpired}
          onTicketCreated={handleTicketCreated}
          onSessionExpired={() => setSessionExpired(true)}
        />
      </div>
    </main>
  );
}
