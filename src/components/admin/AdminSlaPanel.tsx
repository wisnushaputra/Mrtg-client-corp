"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  CalendarPlus,
  Download,
  Printer,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { SlaIncidentTable } from "@/components/sla/SlaIncidentTable";
import { SlaSummaryTable } from "@/components/sla/SlaSummaryTable";
import { type FlattenedSlaIncident } from "@/components/sla/SlaIncidentTable";
import {
  type AdminCustomerDto,
  apiErrorEnvelopeSchema,
  buildAdminSlaExportUrl,
  buildAdminSlaFetchUrl,
  formatMinutesLabel,
  formatSlaMonthLabel,
  formatWibDateTime,
  formatWibDatetimeLocalToOffsetIso,
  getCurrentWibMonth,
  manualSlaEventFormSchema,
  type MonthlySlaReportResultDto,
  resolveAdminCircuitName,
  resolveAdminCustomerName,
  slaApiResponseSchema,
} from "./types";

export interface AdminSlaPanelProps {
  customers: AdminCustomerDto[];
  onSessionExpired: () => void;
}

function AlertExclusionAction({
  incident,
  onUpdated,
  onSessionExpired,
}: {
  incident: FlattenedSlaIncident;
  onUpdated: () => void;
  onSessionExpired: () => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  if (incident.source !== "ALERT") {
    return null;
  }

  async function submitExclusion(
    excludedFromSla: boolean,
    slaExclusionReason: string | null
  ) {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    setErrorText(null);

    try {
      const response = await fetch(`/api/admin/alerts/${incident.id}/sla`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          excludedFromSla,
          slaExclusionReason,
        }),
      });
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setErrorText(
          (parsedError.success && parsedError.data.error.message) ||
            "Gagal memperbarui status pengecualian SLA."
        );
        return;
      }

      setIsOpen(false);
      setReason("");
      onUpdated();
    } catch {
      setErrorText("Gagal terhubung ke server saat memperbarui status SLA.");
    } finally {
      setSubmitting(false);
    }
  }

  if (incident.excludedFromSla) {
    return (
      <div className="inline-flex flex-col items-end gap-1">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void submitExclusion(false, null)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[#19376D] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#19376D] transition-colors hover:bg-[#EBF2FC] disabled:opacity-60 md:min-h-9"
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{submitting ? "Memproses..." : "Hitung Kembali"}</span>
        </button>
        {errorText ? (
          <p role="alert" className="text-[12px] font-medium text-[#B4232C]">
            {errorText}
          </p>
        ) : null}
      </div>
    );
  }

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => {
          setErrorText(null);
          setIsOpen(true);
        }}
        className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[#8E520E] bg-[#FEF5E7] px-3 py-1.5 text-[12px] font-semibold text-[#8E520E] transition-colors hover:bg-[#FDE8C8] md:min-h-9"
      >
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Kecualikan</span>
      </button>
    );
  }

  return (
    <div className="space-y-2 rounded-[6px] border border-[#D7E0EC] bg-[#F4F7FB] p-2.5 text-left">
      <input
        type="text"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        placeholder="Alasan pengecualian (opsional)"
        aria-label="Alasan pengecualian SLA"
        className="min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-2.5 py-1.5 text-[12px] text-[#12264A] focus:border-[#2155A4] focus:outline-none md:min-h-9"
      />
      {errorText ? (
        <p role="alert" className="text-[12px] font-medium text-[#B4232C]">
          {errorText}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void submitExclusion(true, reason.trim() || null)}
          className="inline-flex min-h-11 items-center rounded-[6px] bg-[#19376D] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#12264A] disabled:opacity-60 md:min-h-9"
        >
          {submitting ? "Menyimpan..." : "Konfirmasi Kecualikan"}
        </button>
        <button
          type="button"
          disabled={submitting}
          onClick={() => {
            setIsOpen(false);
            setReason("");
            setErrorText(null);
          }}
          className="inline-flex min-h-11 items-center rounded-[6px] border border-[#D7E0EC] bg-white px-2.5 py-1.5 text-[12px] font-semibold text-[#4E5D73] hover:bg-[#EDF2F8] disabled:opacity-60 md:min-h-9"
        >
          Batal
        </button>
      </div>
    </div>
  );
}

export function AdminSlaPanel({
  customers,
  onSessionExpired,
}: AdminSlaPanelProps) {
  const currentWibMonth = useMemo(() => getCurrentWibMonth(), []);
  const [month, setMonth] = useState<string>(currentWibMonth);
  const [customerId, setCustomerId] = useState<string>("");
  const [reportData, setReportData] =
    useState<MonthlySlaReportResultDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const [manualCircuitId, setManualCircuitId] = useState<string>("");
  const [eventType, setEventType] = useState<"MAINTENANCE" | "DOWNTIME">(
    "MAINTENANCE"
  );
  const [startedAtLocal, setStartedAtLocal] = useState<string>("");
  const [endedAtLocal, setEndedAtLocal] = useState<string>("");
  const [reason, setReason] = useState<string>("");
  const [submittingManual, setSubmittingManual] = useState<boolean>(false);
  const [manualNotice, setManualNotice] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const requestSeqRef = useRef<number>(0);

  const loadSlaReport = useCallback(
    async (
      targetMonth: string,
      targetCustomerId: string,
      signal?: AbortSignal
    ) => {
      const requestSeq = ++requestSeqRef.current;
      setLoading(true);
      setErrorMessage(null);

      try {
        const response = await fetch(
          buildAdminSlaFetchUrl(targetMonth, targetCustomerId),
          { signal }
        );

        if (signal?.aborted || requestSeq !== requestSeqRef.current) {
          return;
        }

        const payload = await response.json().catch(() => null);

        if (!response.ok) {
          if (response.status === 401) {
            onSessionExpired();
            return;
          }
          const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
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

        setReportData(parsed.data.data);
      } catch (error) {
        if (
          signal?.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        setErrorMessage(
          "Tidak dapat terhubung ke server portal saat memuat laporan SLA."
        );
      } finally {
        if (!signal?.aborted && requestSeq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [onSessionExpired]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadSlaReport(month, customerId, controller.signal);
    return () => {
      controller.abort();
    };
  }, [month, customerId, reloadTick, loadSlaReport]);

  const circuitOptions = useMemo(
    () =>
      customers
        .filter((customer) => customer.isActive)
        .flatMap((customer) =>
          customer.circuits
            .filter((circuit) => circuit.isActive)
            .map((circuit) => ({
              id: circuit.id,
              label: `${resolveAdminCustomerName(customer)} | ${resolveAdminCircuitName(circuit)} (#${circuit.cactiGraphId})`,
            }))
        ),
    [customers]
  );

  const selectedCustomerLabel = useMemo(() => {
    if (!customerId) {
      return "Semua Customer Corporate";
    }
    const found = customers.find((item) => item.id === customerId);
    return found ? resolveAdminCustomerName(found) : "Customer Terpilih";
  }, [customers, customerId]);

  const reports = useMemo(() => reportData?.reports ?? [], [reportData]);
  const exportUrl = buildAdminSlaExportUrl(month, customerId);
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

  async function handleManualEventSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setManualNotice(null);

    const startedAtIso = formatWibDatetimeLocalToOffsetIso(startedAtLocal);
    const endedAtIso = formatWibDatetimeLocalToOffsetIso(endedAtLocal);

    const parsed = manualSlaEventFormSchema.safeParse({
      circuitId: manualCircuitId,
      eventType,
      startedAtIso,
      endedAtIso,
      reason,
    });

    if (!parsed.success) {
      setManualNotice({
        kind: "err",
        text:
          parsed.error.issues[0]?.message ??
          "Data event SLA manual tidak valid.",
      });
      return;
    }

    setSubmittingManual(true);
    try {
      const response = await fetch(
        `/api/admin/circuits/${parsed.data.circuitId}/sla-events`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            eventType: parsed.data.eventType,
            startedAt: parsed.data.startedAtIso,
            endedAt: parsed.data.endedAtIso,
            countsTowardSla: parsed.data.eventType === "DOWNTIME",
            reason: parsed.data.reason,
          }),
        }
      );
      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        if (response.status === 401) {
          onSessionExpired();
          return;
        }
        const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
        setManualNotice({
          kind: "err",
          text:
            (parsedError.success && parsedError.data.error.message) ||
            "Gagal menyimpan event SLA manual.",
        });
        return;
      }

      setStartedAtLocal("");
      setEndedAtLocal("");
      setReason("");
      setManualNotice({
        kind: "ok",
        text: "Event SLA manual berhasil disimpan dan laporan diperbarui.",
      });
      setReloadTick((prev) => prev + 1);
    } catch {
      setManualNotice({
        kind: "err",
        text: "Tidak dapat terhubung ke server saat menyimpan event SLA.",
      });
    } finally {
      setSubmittingManual(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Print-only official PT PASS INTERNET INDONESIA letterhead */}
      <section
        data-testid="admin-sla-print-letterhead"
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
              Laporan SLA Bulanan Admin NOC
            </p>
            <p className="mt-1 text-[12px] font-semibold text-[#12264A]">
              {selectedCustomerLabel}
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

      {/* Filter & Export Controls */}
      <section
        aria-label="Filter dan Ekspor Laporan SLA Admin"
        className="no-print rounded-[8px] border border-[#D7E0EC] bg-white p-4 sm:p-5"
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#2155A4]">
              Rekap &amp; Audit SLA NOC
            </p>
            <h2 className="mt-0.5 font-heading text-[20px] font-bold text-[#12264A]">
              Laporan SLA Bulanan Semua Customer
            </h2>
            <p className="mt-0.5 text-[13px] text-[#4E5D73]">
              Kelola pengecualian alert, catat jadwal maintenance atau downtime
              manual, serta ekspor CSV/PDF resmi Passnet.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-end">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="admin-sla-month"
                className="text-[12px] font-semibold text-[#12264A]"
              >
                Bulan Laporan
              </label>
              <input
                id="admin-sla-month"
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

            <div className="flex min-w-0 flex-col gap-1.5">
              <label
                htmlFor="admin-sla-customer"
                className="text-[12px] font-semibold text-[#12264A]"
              >
                Filter Customer
              </label>
              <select
                id="admin-sla-customer"
                value={customerId}
                onChange={(event) => setCustomerId(event.target.value)}
                className="min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
              >
                <option value="">Semua Customer</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {resolveAdminCustomerName(customer)} (@
                    {customer.cactiUsername})
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setReloadTick((prev) => prev + 1)}
              disabled={loading}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-white px-3.5 py-2 text-[14px] font-semibold text-[#2155A4] transition-colors hover:bg-[#EBF2FC] disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`}
                aria-hidden="true"
              />
              <span>Segarkan</span>
            </button>

            <a
              href={exportUrl}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] border border-[#D7E0EC] bg-white px-4 py-2 text-[14px] font-semibold text-[#12264A] transition-colors hover:bg-[#EDF2F8]"
            >
              <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Unduh CSV SLA</span>
            </a>

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A]"
            >
              <Printer className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Cetak / Simpan PDF</span>
            </button>
          </div>
        </div>
      </section>

      {loading ? (
        <section
          aria-live="polite"
          className="rounded-[8px] border border-[#D7E0EC] bg-white p-8 text-center"
        >
          <p className="text-[14px] font-semibold text-[#12264A]">
            Memuat laporan SLA admin...
          </p>
          <p className="mt-1 text-[12px] text-[#4E5D73]">
            Mengumpulkan rekap downtime dan event manual periode {periodTitle}.
          </p>
        </section>
      ) : errorMessage ? (
        <section
          role="alert"
          className="rounded-[8px] border border-[#B4232C] bg-[#FDEEEF] p-5 text-[#12264A]"
        >
          <h3 className="font-heading text-[18px] font-bold text-[#B4232C]">
            Gagal Muat Laporan SLA
          </h3>
          <p className="mt-1 text-[14px] text-[#12264A]">{errorMessage}</p>
          <button
            type="button"
            onClick={() => setReloadTick((prev) => prev + 1)}
            className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-[6px] border border-[#B4232C] bg-white px-4 py-2 text-[14px] font-semibold text-[#B4232C] hover:bg-[#FDEEEF]"
          >
            <RefreshCw className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Muat Ulang</span>
          </button>
        </section>
      ) : reports.length === 0 ? (
        <section className="rounded-[8px] border border-[#D7E0EC] bg-white p-8 text-center">
          <h3 className="font-heading text-[18px] font-bold text-[#12264A]">
            Belum ada circuit untuk laporan SLA
          </h3>
          <p className="mt-1 text-[14px] text-[#4E5D73]">
            Pilih filter customer lain atau pastikan customer telah memiliki
            circuit aktif.
          </p>
        </section>
      ) : (
        <>
          <section
            aria-label="Ringkasan Agregat SLA Admin"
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
                Circuit Terpantau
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
                Maintenance / Dikecualikan
              </p>
              <p className="mt-1 font-mono text-[24px] font-bold tabular-nums text-[#4E5D73]">
                {formatMinutesLabel(totals.excludedMinutes)}
              </p>
              <p className="mt-1 text-[12px] text-[#4E5D73]">
                Tidak memotong persentase SLA
              </p>
            </div>
          </section>

          <SlaSummaryTable reports={reports} showCustomerColumn />

          <SlaIncidentTable
            reports={reports}
            showCustomerColumn
            renderIncidentAction={(incident) => (
              <AlertExclusionAction
                incident={incident}
                onUpdated={() => setReloadTick((prev) => prev + 1)}
                onSessionExpired={onSessionExpired}
              />
            )}
          />
        </>
      )}

      {/* Manual SLA Event Form */}
      <section
        aria-label="Catat Event SLA Manual NOC"
        className="no-print rounded-[8px] border border-[#D7E0EC] bg-white p-4 sm:p-5"
      >
        <div className="border-b border-[#E4EBF4] pb-3">
          <h3 className="font-heading text-[18px] font-bold text-[#12264A]">
            Tambah Event SLA Manual (Maintenance / Downtime)
          </h3>
          <p className="mt-0.5 text-[12px] text-[#4E5D73]">
            Catat jadwal maintenance terjadwal (dikecualikan dari SLA) atau
            downtime terkonfirmasi NOC pada zona waktu WIB.
          </p>
        </div>

        <form
          data-testid="manual-sla-event-form"
          onSubmit={handleManualEventSubmit}
          className="mt-4 space-y-4"
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="min-w-0">
              <label
                htmlFor="manual-sla-circuit"
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Circuit
              </label>
              <select
                id="manual-sla-circuit"
                value={manualCircuitId}
                onChange={(event) => setManualCircuitId(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
              >
                <option value="">Pilih circuit...</option>
                {circuitOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label
                htmlFor="manual-sla-event-type"
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Jenis Event
              </label>
              <select
                id="manual-sla-event-type"
                value={eventType}
                onChange={(event) =>
                  setEventType(
                    event.target.value as "MAINTENANCE" | "DOWNTIME"
                  )
                }
                className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
              >
                <option value="MAINTENANCE">
                  MAINTENANCE (Dikecualikan dari SLA)
                </option>
                <option value="DOWNTIME">DOWNTIME (Dihitung ke SLA)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label
                htmlFor="manual-sla-started-at"
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Mulai (WIB)
              </label>
              <input
                id="manual-sla-started-at"
                type="datetime-local"
                value={startedAtLocal}
                onChange={(event) => setStartedAtLocal(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="manual-sla-ended-at"
                className="block text-[12px] font-semibold text-[#12264A]"
              >
                Selesai (WIB)
              </label>
              <input
                id="manual-sla-ended-at"
                type="datetime-local"
                value={endedAtLocal}
                onChange={(event) => setEndedAtLocal(event.target.value)}
                className="mt-1 min-h-11 w-full rounded-[6px] border border-[#7A8CA5] bg-white px-3 py-2 font-mono text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="manual-sla-reason"
              className="block text-[12px] font-semibold text-[#12264A]"
            >
              Alasan / Catatan NOC
            </label>
            <textarea
              id="manual-sla-reason"
              rows={2}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Contoh: Maintenance router inti Antapani atau gangguan fiber terkonfirmasi."
              className="mt-1 w-full rounded-[6px] border border-[#7A8CA5] bg-white p-3 text-[14px] text-[#12264A] focus:border-[#2155A4] focus:outline-none"
            />
          </div>

          {manualNotice ? (
            <p
              role={manualNotice.kind === "err" ? "alert" : "status"}
              className={`text-[13px] font-medium ${
                manualNotice.kind === "err"
                  ? "text-[#B4232C]"
                  : "text-[#1B6B4F]"
              }`}
            >
              {manualNotice.text}
            </p>
          ) : null}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submittingManual}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A] disabled:opacity-60"
            >
              <CalendarPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {submittingManual ? "Menyimpan..." : "Simpan Event SLA"}
              </span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
