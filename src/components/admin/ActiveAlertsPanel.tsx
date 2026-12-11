"use client";

import { useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  Wifi,
  WifiOff,
} from "lucide-react";
import {
  type AdminAlertDto,
  apiErrorEnvelopeSchema,
  type CactiHealthDto,
  cactiHealthApiResponseSchema,
  checkNowApiResponseSchema,
  type CheckNowResultDto,
  formatWibDateTime,
  resolveAdminCustomerName,
} from "./types";

export interface ActiveAlertsPanelProps {
  alerts: AdminAlertDto[];
  loading: boolean;
  errorMessage: string | null;
  onRefreshAlerts: () => Promise<void> | void;
  onSessionExpired: () => void;
}

export function ActiveAlertsPanel({
  alerts,
  loading,
  errorMessage,
  onRefreshAlerts,
  onSessionExpired,
}: ActiveAlertsPanelProps) {
  const [checkingNow, setCheckingNow] = useState(false);
  const [checkResult, setCheckResult] = useState<CheckNowResultDto | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [checkingHealth, setCheckingHealth] = useState(false);
  const [healthStatus, setHealthStatus] = useState<CactiHealthDto | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const activeLinkDownAlerts = alerts.filter(
    (alert) => alert.status === "ACTIVE" && alert.alertType === "LINK_DOWN"
  );

  async function handleCheckNow() {
    if (checkingNow) {
      return;
    }
    setCheckingNow(true);
    setCheckError(null);

    try {
      const response = await fetch("/api/admin/alerts/check-now", {
        method: "POST",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setCheckError(
          (parsedError.success && parsedError.data.error.message) ||
            "Pemeriksaan alert Cacti gagal dijalankan."
        );
        return;
      }

      const parsed = checkNowApiResponseSchema.safeParse(payload);
      if (!parsed.success) {
        setCheckError("Format respons pemeriksaan monitoring tidak valid.");
        return;
      }

      setCheckResult(parsed.data.data);
      await onRefreshAlerts();
    } catch {
      setCheckError("Tidak dapat terhubung ke server portal saat memeriksa alert.");
    } finally {
      setCheckingNow(false);
    }
  }

  async function handleCheckCactiHealth() {
    if (checkingHealth) {
      return;
    }
    setCheckingHealth(true);
    setHealthError(null);

    try {
      const response = await fetch("/api/admin/cacti/health", {
        method: "GET",
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setHealthError(
          (parsedError.success && parsedError.data.error.message) ||
            "Pemeriksaan koneksi Cacti gagal."
        );
        return;
      }

      const parsed = cactiHealthApiResponseSchema.safeParse(payload);
      if (!parsed.success) {
        setHealthError("Format status koneksi Cacti tidak valid.");
        return;
      }

      setHealthStatus(parsed.data.data);
    } catch {
      setHealthError("Tidak dapat menghubungi endpoint health check Cacti.");
    } finally {
      setCheckingHealth(false);
    }
  }

  const hasActiveDown = activeLinkDownAlerts.length > 0;

  return (
    <section
      aria-label="Panel Alert Link Down Aktif dan Status Cacti"
      className={`rounded-[8px] border p-4 sm:p-5 ${
        hasActiveDown
          ? "border-[#B4232C] bg-[#FDEEEF]"
          : "border-[#D7E0EC] bg-white"
      }`}
    >
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          {hasActiveDown ? (
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-[#B4232C]"
              aria-hidden="true"
            />
          ) : (
            <CheckCircle2
              className="mt-0.5 h-5 w-5 shrink-0 text-[#1B6B4F]"
              aria-hidden="true"
            />
          )}

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
                Status Link Down Aktif (&gt; 5 Menit)
              </h2>
              <span
                className={`rounded-[4px] px-2 py-0.5 font-mono text-[12px] font-semibold ${
                  hasActiveDown
                    ? "bg-[#B4232C] text-white"
                    : "bg-[#EAF6F1] text-[#1B6B4F]"
                }`}
              >
                {hasActiveDown
                  ? `${activeLinkDownAlerts.length} Link Down Aktif`
                  : "Semua Circuit Normal"}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[#4E5D73]">
              Monitoring threshold traffic Cacti otomatis dengan konfirmasi durasi
              lebih dari 5 menit (300 detik).
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {healthStatus ? (
            <span
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-[4px] px-3 py-1.5 text-[12px] font-semibold md:min-h-9 ${
                healthStatus.reachable
                  ? "bg-[#EAF6F1] text-[#1B6B4F]"
                  : "bg-[#FDEEEF] text-[#B4232C]"
              }`}
            >
              {healthStatus.reachable ? (
                <Wifi className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              )}
              <span>
                {healthStatus.reachable ? "Terhubung" : "Tidak Terjangkau"}
              </span>
              <span className="font-mono">({healthStatus.latencyMs} ms)</span>
            </span>
          ) : null}

          <button
            type="button"
            onClick={handleCheckCactiHealth}
            disabled={checkingHealth}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-white px-3.5 py-2 text-[14px] font-semibold text-[#12264A] transition-colors hover:bg-[#EDF2F8] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {checkingHealth ? "Mengecek Cacti..." : "Cek Koneksi Cacti"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleCheckNow}
            disabled={checkingNow}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw
              className={`h-4 w-4 shrink-0 ${checkingNow ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            <span>{checkingNow ? "Memeriksa..." : "Cek Sekarang"}</span>
          </button>
        </div>
      </div>

      {checkResult ? (
        <div
          role="status"
          className="mt-3 rounded-[6px] border border-[#D7E0EC] bg-white px-3.5 py-2.5 text-[13px] text-[#12264A]"
        >
          {checkResult.skippedReason ? (
            <span className="font-medium text-[#8E520E]">
              Pemeriksaan dilewati ({checkResult.skippedReason}). Pastikan
              kredensial layanan Cacti telah dikonfigurasi di server.
            </span>
          ) : (
            <span>
              Hasil pemeriksaan:{" "}
              <strong className="font-mono">{checkResult.checked} circuit dicek</strong>
              ,{" "}
              <strong className="font-mono">
                {checkResult.openedAlerts} alert baru
              </strong>
              ,{" "}
              <strong className="font-mono">
                {checkResult.resolvedAlerts} alert pulih
              </strong>
              .
            </span>
          )}
        </div>
      ) : null}

      {checkError ? (
        <p role="alert" className="mt-3 text-[13px] font-medium text-[#B4232C]">
          {checkError}
        </p>
      ) : null}

      {healthError ? (
        <p role="alert" className="mt-2 text-[13px] font-medium text-[#B4232C]">
          {healthError}
        </p>
      ) : null}

      {errorMessage ? (
        <p role="alert" className="mt-3 text-[13px] font-medium text-[#B4232C]">
          {errorMessage}
        </p>
      ) : null}

      {loading && activeLinkDownAlerts.length === 0 ? (
        <p className="mt-3 text-[13px] text-[#4E5D73]">
          Memuat status alert link down aktif...
        </p>
      ) : null}

      {hasActiveDown ? (
        <ul className="mt-3 space-y-2">
          {activeLinkDownAlerts.map((alert) => {
            const customerLabel = alert.customer
              ? resolveAdminCustomerName(alert.customer)
              : alert.customerId;
            const circuitLabel =
              alert.circuit?.displayName ||
              alert.circuit?.displayAlias?.trim() ||
              alert.circuit?.cactiRawTitle ||
              alert.circuitId;

            return (
              <li
                key={alert.id}
                className="flex flex-col gap-1.5 rounded-[6px] border border-[#B4232C]/40 bg-white px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14px] font-bold text-[#12264A]">
                      {customerLabel}
                    </span>
                    <span className="text-[13px] font-semibold text-[#B4232C]">
                      {circuitLabel}
                    </span>
                    {alert.circuit?.cactiGraphId ? (
                      <span className="rounded-[4px] bg-[#EDF2F8] px-2 py-0.5 font-mono text-[12px] text-[#4E5D73]">
                        Graph #{alert.circuit.cactiGraphId}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-[13px] text-[#4E5D73]">
                    {alert.message}
                  </p>
                </div>
                <span className="shrink-0 font-mono text-[12px] font-medium text-[#B4232C]">
                  Mulai: {formatWibDateTime(alert.startedAt)}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
