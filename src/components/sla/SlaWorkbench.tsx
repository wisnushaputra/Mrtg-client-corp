"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download, Printer, RefreshCw } from "lucide-react";
import { SlaIncidentTable } from "./SlaIncidentTable";
import { SlaSummaryTable } from "./SlaSummaryTable";
import {
  apiErrorEnvelopeSchema,
  buildSlaExportUrl,
  buildSlaFetchUrl,
  formatMinutesLabel,
  formatSlaMonthLabel,
  formatWibDateTime,
  getCurrentWibMonth,
  type MonthlySlaReportResultDto,
  slaApiResponseSchema,
} from "./types";

export interface SlaWorkbenchProps {
  companyName?: string;
  cactiUsername?: string;
}

interface CircuitOption {
  id: string;
  label: string;
  cactiGraphId: number;
}

export function SlaWorkbench({
  companyName,
  cactiUsername,
}: SlaWorkbenchProps) {
  const currentWibMonth = useMemo(() => getCurrentWibMonth(), []);
  const [month, setMonth] = useState<string>(currentWibMonth);
  const [circuitId, setCircuitId] = useState<string>("");
  const [circuitOptions, setCircuitOptions] = useState<CircuitOption[]>([]);
  const [reportData, setReportData] =
    useState<MonthlySlaReportResultDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const requestSeqRef = useRef<number>(0);

  const loadSlaReport = useCallback(
    async (targetMonth: string, targetCircuitId: string, signal?: AbortSignal) => {
      const requestSeq = ++requestSeqRef.current;
      setLoading(true);
      setErrorMessage(null);

      try {
        const response = await fetch(
          buildSlaFetchUrl(targetMonth, targetCircuitId),
          { signal }
        );

        if (signal?.aborted || requestSeq !== requestSeqRef.current) {
          return;
        }

        const payload = await response.json().catch(() => null);

        if (!response.ok) {
          const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
          const errorCode = parsedError.success
            ? parsedError.data.error.code
            : undefined;

          if (
            response.status === 401 ||
            errorCode === "UNAUTHORIZED" ||
            errorCode === "CACTI_SESSION_EXPIRED"
          ) {
            setSessionExpired(true);
            setReportData(null);
            return;
          }

          setSessionExpired(false);
          setErrorMessage(
            (parsedError.success && parsedError.data.error.message) ||
              "Laporan SLA bulanan gagal dimuat."
          );
          return;
        }

        const parsed = slaApiResponseSchema.safeParse(payload);
        if (!parsed.success) {
          setErrorMessage("Format data laporan SLA dari server tidak valid.");
          return;
        }

        setSessionExpired(false);
        setReportData(parsed.data.data);

        const nextOptions = parsed.data.data.reports.map((item) => ({
          id: item.circuitId,
          label: item.label,
          cactiGraphId: item.cactiGraphId,
        }));

        if (!targetCircuitId.trim()) {
          setCircuitOptions(nextOptions);
        } else {
          setCircuitOptions((prev) => {
            const byId = new Map<string, CircuitOption>();
            for (const existing of prev) {
              byId.set(existing.id, existing);
            }
            for (const incoming of nextOptions) {
              byId.set(incoming.id, incoming);
            }
            return Array.from(byId.values());
          });
        }
      } catch (error) {
        if (
          signal?.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        setErrorMessage(
          "Tidak dapat terhubung ke server portal. Silakan coba muat ulang."
        );
      } finally {
        if (!signal?.aborted && requestSeq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadSlaReport(month, circuitId, controller.signal);
    return () => {
      controller.abort();
    };
  }, [month, circuitId, reloadTick, loadSlaReport]);

  const reports = useMemo(() => reportData?.reports ?? [], [reportData]);
  const exportUrl = buildSlaExportUrl(month, circuitId);
  const customerIdentity =
    [companyName, cactiUsername].filter(Boolean).join(" / ") ||
    "Customer Corporate";
  const periodTitle = formatSlaMonthLabel(reportData?.month ?? month);

  const totals = useMemo(() => {
    let countedMinutes = 0;
    let excludedMinutes = 0;
    let belowTargetCount = 0;
    for (const item of reports) {
      countedMinutes += item.totalDowntimeMinutes;
      excludedMinutes += item.excludedMinutes;
      if (item.hasData && item.meetsTarget === false) {
        belowTargetCount += 1;
      }
    }
    return {
      countedMinutes: Math.round(countedMinutes * 100) / 100,
      excludedMinutes: Math.round(excludedMinutes * 100) / 100,
      belowTargetCount,
    };
  }, [reports]);

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Print-only official PT PASS INTERNET INDONESIA letterhead */}
      <section
        data-testid="sla-print-letterhead"
        className="print-only border-b-2 border-[#12264A] pb-4"
      >
        <div className="flex items-start justify-between gap-6">
          <div>
            <p className="font-heading text-[20px] font-bold text-[#12264A]">
              PT PASS INTERNET INDONESIA (Passnet)
            </p>
            <p className="mt-1 text-[12px] text-[#4E5D73]">
              Jl Kalijati Indah Barat No 48, Antapani Kulon, Bandung, Jawa Barat
              40291
            </p>
            <p className="mt-0.5 font-mono text-[12px] text-[#4E5D73]">
              Telp / CS: +62 813-2442-2005 | WA NOC: +62 89 9224 4777
            </p>
          </div>
          <div className="text-right">
            <p className="font-heading text-[16px] font-bold uppercase tracking-wide text-[#12264A]">
              Laporan SLA Bulanan
            </p>
            <p className="mt-1 text-[12px] font-semibold text-[#12264A]">
              {customerIdentity}
            </p>
            <p className="mt-0.5 text-[12px] text-[#4E5D73]">
              Periode: {periodTitle} (WIB)
            </p>
            {reportData ? (
              <p className="mt-0.5 font-mono text-[11px] text-[#4E5D73]">
                {formatWibDateTime(reportData.windowStart)} s.d.{" "}
                {formatWibDateTime(reportData.windowEnd)}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      {/* Screen header & filter controls */}
      <section className="no-print rounded-[8px] border border-[#D7E0EC] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#2155A4]">
              Service Level Agreement
            </p>
            <h1 className="mt-1 font-heading text-[24px] font-bold text-[#12264A]">
              Laporan SLA Bulanan
            </h1>
            <p className="mt-1 text-[14px] text-[#4E5D73]">
              Rekap uptime mandiri zona waktu WIB (UTC+7) untuk{" "}
              <span className="font-semibold text-[#12264A]">
                {customerIdentity}
              </span>
              .
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="sla-month-input"
                className="text-[12px] font-semibold text-[#12264A]"
              >
                Bulan Laporan
              </label>
              <input
                id="sla-month-input"
                type="month"
                value={month}
                max={currentWibMonth}
                onChange={(event) => {
                  const nextValue = event.target.value;
                  if (nextValue) {
                    setMonth(nextValue);
                  }
                }}
                className="min-h-11 rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="sla-circuit-select"
                className="text-[12px] font-semibold text-[#12264A]"
              >
                Filter Circuit
              </label>
              <select
                id="sla-circuit-select"
                value={circuitId}
                onChange={(event) => setCircuitId(event.target.value)}
                className="min-h-11 rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
              >
                <option value="">Semua Circuit</option>
                {circuitOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label} (#{option.cactiGraphId})
                  </option>
                ))}
              </select>
            </div>

            <a
              href={exportUrl}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-white px-4 py-2 text-[14px] font-semibold text-[#12264A] transition-colors hover:bg-[#EDF2F8]"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Unduh CSV</span>
            </a>

            <button
              type="button"
              onClick={() => window.print()}
              className="no-print inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A]"
            >
              <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Cetak / Simpan PDF</span>
            </button>
          </div>
        </div>
      </section>

      {/* Explicit state: 401 Session Expired */}
      {sessionExpired ? (
        <section
          role="alert"
          className="rounded-[8px] border border-[#B4232C] bg-[#FDEEEF] p-5 text-[#12264A]"
        >
          <h2 className="font-heading text-[18px] font-bold text-[#B4232C]">
            Sesi Portal Berakhir
          </h2>
          <p className="mt-1 text-[14px] text-[#12264A]">
            Sesi login customer Anda sudah tidak aktif. Silakan masuk kembali
            untuk melihat laporan SLA.
          </p>
          <Link
            href="/login"
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A]"
          >
            Masuk Kembali
          </Link>
        </section>
      ) : loading ? (
        <section
          aria-live="polite"
          className="rounded-[8px] border border-[#D7E0EC] bg-white p-8 text-center"
        >
          <p className="text-[14px] font-semibold text-[#12264A]">
            Memuat laporan SLA bulanan...
          </p>
          <p className="mt-1 text-[12px] text-[#4E5D73]">
            Menghitung interval downtime dan maintenance periode {periodTitle}.
          </p>
        </section>
      ) : errorMessage ? (
        <section
          role="alert"
          className="rounded-[8px] border border-[#B4232C] bg-[#FDEEEF] p-5 text-[#12264A]"
        >
          <h2 className="font-heading text-[18px] font-bold text-[#B4232C]">
            Gagal Muat Laporan SLA
          </h2>
          <p className="mt-1 text-[14px] text-[#12264A]">{errorMessage}</p>
          <button
            type="button"
            onClick={() => setReloadTick((prev) => prev + 1)}
            className="mt-4 inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#B4232C] bg-white px-4 py-2 text-[14px] font-semibold text-[#B4232C] hover:bg-[#FDEEEF]"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Muat Ulang</span>
          </button>
        </section>
      ) : reports.length === 0 ? (
        <section className="rounded-[8px] border border-[#D7E0EC] bg-white p-8 text-center">
          <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
            Belum ada circuit untuk laporan SLA
          </h2>
          <p className="mt-1 text-[14px] text-[#4E5D73]">
            Circuit aktif milik akun Anda akan muncul di laporan SLA bulanan
            setelah tersinkron dari Cacti atau ditambahkan oleh tim NOC.
          </p>
        </section>
      ) : (
        <>
          {/* Period & aggregate summary cards */}
          <section
            aria-label="Ringkasan Periode Laporan SLA"
            className="print-break-inside-avoid grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-4">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                Periode Laporan (WIB)
              </p>
              <p className="mt-1 font-heading text-[18px] font-bold text-[#12264A]">
                {periodTitle}
              </p>
              {reportData ? (
                <p className="mt-1 font-mono text-[12px] text-[#4E5D73]">
                  {formatWibDateTime(reportData.windowStart)} s.d.{" "}
                  {formatWibDateTime(reportData.windowEnd)}
                </p>
              ) : null}
            </div>

            <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-4">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                Jumlah Circuit
              </p>
              <p className="mt-1 font-mono text-[24px] font-bold tabular-nums text-[#12264A]">
                {reports.length}
              </p>
              <p className="mt-1 text-[12px] text-[#4E5D73]">
                {totals.belowTargetCount === 0
                  ? "Semua circuit berdata memenuhi target"
                  : `${totals.belowTargetCount} circuit di bawah target SLA`}
              </p>
            </div>

            <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-4">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                Total Downtime Dihitung
              </p>
              <p className="mt-1 font-mono text-[24px] font-bold tabular-nums text-[#12264A]">
                {formatMinutesLabel(totals.countedMinutes)}
              </p>
              <p className="mt-1 text-[12px] text-[#4E5D73]">
                Memotong persentase uptime SLA
              </p>
            </div>

            <div className="rounded-[8px] border border-[#D7E0EC] bg-white p-4">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                Maintenance Dikecualikan
              </p>
              <p className="mt-1 font-mono text-[24px] font-bold tabular-nums text-[#4E5D73]">
                {formatMinutesLabel(totals.excludedMinutes)}
              </p>
              <p className="mt-1 text-[12px] text-[#4E5D73]">
                Tidak memotong persentase SLA
              </p>
            </div>
          </section>

          <SlaSummaryTable reports={reports} />

          <SlaIncidentTable reports={reports} />
        </>
      )}
    </main>
  );
}
