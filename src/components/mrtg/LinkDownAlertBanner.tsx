import Link from "next/link";
import { AlertTriangle, Ticket } from "lucide-react";
import {
  type CircuitAlertDto,
  type CustomerCircuitDto,
  formatWibDateTime,
  resolveCircuitDisplayName,
} from "./types";

export interface LinkDownAlertBannerProps {
  alerts: CircuitAlertDto[];
  circuits?: CustomerCircuitDto[];
}

export function LinkDownAlertBanner({
  alerts,
  circuits = [],
}: LinkDownAlertBannerProps) {
  const activeLinkDownAlerts = alerts.filter(
    (alert) => alert.status === "ACTIVE" && alert.alertType === "LINK_DOWN"
  );

  if (activeLinkDownAlerts.length === 0) {
    return null;
  }

  const circuitLookup = new Map(
    circuits.map((circuit) => [circuit.id, circuit])
  );

  return (
    <section
      role="alert"
      aria-live="polite"
      className="rounded-[8px] border border-[#B4232C] border-l-4 border-l-[#B4232C] bg-[#FDEEEF] p-4 text-[#12264A]"
    >
      <div className="space-y-3">
        {activeLinkDownAlerts.map((alert) => {
          const matchedCircuit = circuitLookup.get(alert.circuitId);
          const graphId =
            alert.circuit?.cactiGraphId ?? matchedCircuit?.cactiGraphId ?? null;
          const circuitName = alert.circuit
            ? alert.circuit.displayAlias?.trim() ||
              alert.circuit.displayName?.trim() ||
              alert.circuit.cactiRawTitle
            : matchedCircuit
              ? resolveCircuitDisplayName(matchedCircuit)
              : "Circuit Corporate";
          const ctaLabel =
            graphId !== null
              ? `Buat Tiket Circuit #${graphId}`
              : "Buat Tiket Circuit";

          return (
            <div
              key={alert.id}
              className="flex flex-col gap-3 border-b border-[#B4232C]/20 pb-3 last:border-b-0 last:pb-0 md:flex-row md:items-center md:justify-between"
            >
              <div className="flex items-start gap-3">
                <AlertTriangle
                  className="mt-0.5 h-5 w-5 shrink-0 text-[#B4232C]"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-block rounded-[4px] bg-[#B4232C] px-2 py-0.5 text-[12px] font-semibold text-white">
                      Link Down (&gt; 5 Menit)
                    </span>
                    <span className="font-heading text-[14px] font-bold text-[#12264A]">
                      {circuitName}
                    </span>
                    {graphId !== null ? (
                      <span className="font-mono text-[12px] font-semibold text-[#B4232C]">
                        ID #{graphId}
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[14px] text-[#12264A]">
                    Mulai terdeteksi:{" "}
                    <span className="font-mono font-semibold">
                      {formatWibDateTime(alert.startedAt)}
                    </span>
                    . Status alert akan otomatis ditutup saat traffic kembali
                    normal.
                  </p>
                </div>
              </div>

              <Link
                href={`/tickets?circuitId=${encodeURIComponent(alert.circuitId)}`}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-[6px] bg-[#B4232C] px-4 py-2 text-[14px] font-semibold text-white transition-colors hover:bg-[#12264A]"
              >
                <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{ctaLabel}</span>
              </Link>
            </div>
          );
        })}
      </div>
    </section>
  );
}
