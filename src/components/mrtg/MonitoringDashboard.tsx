"use client";

import { useCallback, useEffect, useState } from "react";
import { CircuitContextBar } from "./CircuitContextBar";
import { GraphViewport } from "./GraphViewport";
import { HistoryPreviewStrip } from "./HistoryPreviewStrip";
import { LinkDownAlertBanner } from "./LinkDownAlertBanner";
import { NocHelpCard } from "./NocHelpCard";
import {
  alertsApiResponseSchema,
  apiErrorEnvelopeSchema,
  type CircuitAlertDto,
  circuitsApiResponseSchema,
  type CustomerCircuitDto,
  type GraphRange,
} from "./types";

export function MonitoringDashboard() {
  const [circuits, setCircuits] = useState<CustomerCircuitDto[]>([]);
  const [alerts, setAlerts] = useState<CircuitAlertDto[]>([]);
  const [selectedCircuitId, setSelectedCircuitId] = useState<string | null>(
    null
  );
  const [range, setRange] = useState<GraphRange>("daily");
  const [cacheBust, setCacheBust] = useState<number | null>(null);
  const [circuitsLoading, setCircuitsLoading] = useState(true);
  const [circuitsError, setCircuitsError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [sessionExpired, setSessionExpired] = useState(false);

  const loadInitialData = useCallback(async () => {
    setCircuitsLoading(true);
    setCircuitsError(null);

    try {
      const [circuitsRes, alertsRes] = await Promise.all([
        fetch("/api/circuits"),
        fetch("/api/alerts?status=ACTIVE").catch(() => null),
      ]);

      const circuitsPayload = await circuitsRes.json().catch(() => null);

      if (!circuitsRes.ok) {
        const parsedError = apiErrorEnvelopeSchema.safeParse(circuitsPayload);
        const code = parsedError.success
          ? parsedError.data.error.code
          : undefined;
        if (
          circuitsRes.status === 401 ||
          code === "CACTI_SESSION_EXPIRED" ||
          code === "UNAUTHORIZED"
        ) {
          setSessionExpired(true);
          setCircuits([]);
          return;
        }
        setCircuitsError(
          (parsedError.success && parsedError.data.error.message) ||
            "Daftar circuit gagal dimuat."
        );
        return;
      }

      const parsedCircuits =
        circuitsApiResponseSchema.safeParse(circuitsPayload);
      if (!parsedCircuits.success) {
        setCircuitsError("Format data circuit tidak valid.");
        return;
      }

      const loadedCircuits = parsedCircuits.data.data;
      setCircuits(loadedCircuits);
      setSelectedCircuitId((prev) => {
        if (prev && loadedCircuits.some((item) => item.id === prev)) {
          return prev;
        }
        return loadedCircuits[0]?.id ?? null;
      });

      if (alertsRes && alertsRes.ok) {
        const alertsPayload = await alertsRes.json().catch(() => null);
        const parsedAlerts = alertsApiResponseSchema.safeParse(alertsPayload);
        if (parsedAlerts.success) {
          setAlerts(parsedAlerts.data.data);
        }
      }
    } catch {
      setCircuitsError(
        "Tidak dapat terhubung ke server portal. Silakan muat ulang."
      );
    } finally {
      setCircuitsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInitialData();
  }, [loadInitialData]);

  async function handleRefresh() {
    if (isRefreshing) {
      return;
    }

    setIsRefreshing(true);
    setCacheBust(Date.now());

    try {
      const [syncRes, alertsRes] = await Promise.all([
        fetch("/api/circuits/sync", { method: "POST" }),
        fetch("/api/alerts?status=ACTIVE").catch(() => null),
      ]);

      const syncPayload = await syncRes.json().catch(() => null);
      if (!syncRes.ok) {
        const parsedError = apiErrorEnvelopeSchema.safeParse(syncPayload);
        const code = parsedError.success
          ? parsedError.data.error.code
          : undefined;
        if (
          syncRes.status === 401 ||
          code === "CACTI_SESSION_EXPIRED" ||
          code === "UNAUTHORIZED"
        ) {
          setSessionExpired(true);
          return;
        }
      } else {
        const parsedCircuits = circuitsApiResponseSchema.safeParse(syncPayload);
        if (parsedCircuits.success) {
          const synced = parsedCircuits.data.data;
          setCircuits(synced);
          setSelectedCircuitId((prev) => {
            if (prev && synced.some((item) => item.id === prev)) {
              return prev;
            }
            return synced[0]?.id ?? null;
          });
        }
      }

      if (alertsRes && alertsRes.ok) {
        const alertsPayload = await alertsRes.json().catch(() => null);
        const parsedAlerts = alertsApiResponseSchema.safeParse(alertsPayload);
        if (parsedAlerts.success) {
          setAlerts(parsedAlerts.data.data);
        }
      }
    } catch {
      // Keep existing circuits and let GraphViewport reload image with new cacheBust.
    } finally {
      setIsRefreshing(false);
    }
  }

  const selectedCircuit =
    circuits.find((circuit) => circuit.id === selectedCircuitId) ??
    circuits[0] ??
    null;

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-5 px-4 py-6 sm:px-6 lg:px-8">
      <div className="space-y-1">
        <h1 className="font-heading text-[24px] font-bold leading-tight text-[#12264A]">
          Monitoring Traffic MRTG
        </h1>
        <p className="text-[14px] text-[#4E5D73]">
          Pantau grafik pemakaian bandwidth circuit corporate dan status link
          secara real-time.
        </p>
      </div>

      <LinkDownAlertBanner alerts={alerts} circuits={circuits} />

      <CircuitContextBar
        circuits={circuits}
        selectedCircuitId={selectedCircuit?.id ?? null}
        onSelectCircuit={(circuitId) => setSelectedCircuitId(circuitId)}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
      />

      <GraphViewport
        circuitsLoading={circuitsLoading}
        circuitsError={circuitsError}
        circuit={selectedCircuit}
        range={range}
        cacheBust={cacheBust}
        sessionExpired={sessionExpired}
        onRangeChange={(nextRange) => setRange(nextRange)}
        onRetry={handleRefresh}
        onRetryLoadCircuits={loadInitialData}
        onSessionExpired={() => setSessionExpired(true)}
      />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {selectedCircuit && !sessionExpired ? (
          <>
            <div className="lg:col-span-8">
              <HistoryPreviewStrip
                circuit={selectedCircuit}
                activeRange={range}
                cacheBust={cacheBust}
                onSelectRange={(nextRange) => setRange(nextRange)}
              />
            </div>
            <div className="lg:col-span-4">
              <NocHelpCard circuit={selectedCircuit} />
            </div>
          </>
        ) : (
          <div className="lg:col-span-12">
            <NocHelpCard circuit={selectedCircuit} />
          </div>
        )}
      </div>
    </main>
  );
}
