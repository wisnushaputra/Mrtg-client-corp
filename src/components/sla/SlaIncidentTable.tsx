import type { ReactNode } from "react";
import {
  type CircuitMonthlySlaReportDto,
  formatMinutesLabel,
  formatWibDateTime,
  type SlaIncidentItemDto,
} from "./types";

export interface FlattenedSlaIncident extends SlaIncidentItemDto {
  circuitId: string;
  circuitLabel: string;
  cactiGraphId: number;
  customerName?: string | null;
}

export interface SlaIncidentTableProps {
  reports: ReadonlyArray<CircuitMonthlySlaReportDto>;
  showCustomerColumn?: boolean;
  renderIncidentAction?: (incident: FlattenedSlaIncident) => ReactNode;
}

function getKindBadge(incident: FlattenedSlaIncident): {
  label: string;
  sourceLabel: string;
  pillClass: string;
} {
  const sourceLabel = incident.source === "ALERT" ? "Otomatis" : "Manual NOC";
  if (incident.kind === "MAINTENANCE") {
    return {
      label: "MAINTENANCE",
      sourceLabel,
      pillClass: "bg-[#FEF5E7] text-[#8E520E]",
    };
  }
  if (!incident.countsTowardSla) {
    return {
      label: `${incident.kind} (Dikecualikan)`,
      sourceLabel,
      pillClass: "bg-[#EDF2F8] text-[#4E5D73]",
    };
  }
  return {
    label: incident.kind,
    sourceLabel,
    pillClass: "bg-[#FDEEEF] text-[#B4232C]",
  };
}

function IncidentSection({
  title,
  subtitle,
  emptyText,
  testId,
  incidents,
  showCustomerColumn,
  showExclusionColumn,
  renderIncidentAction,
}: {
  title: string;
  subtitle: string;
  emptyText: string;
  testId: string;
  incidents: ReadonlyArray<FlattenedSlaIncident>;
  showCustomerColumn: boolean;
  showExclusionColumn: boolean;
  renderIncidentAction?: (incident: FlattenedSlaIncident) => ReactNode;
}) {
  return (
    <section
      data-testid={testId}
      aria-label={title}
      className="print-break-inside-avoid rounded-[8px] border border-[#D7E0EC] bg-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D7E0EC] px-4 py-3 sm:px-5">
        <div>
          <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
            {title}
          </h2>
          <p className="mt-0.5 text-[12px] text-[#4E5D73]">{subtitle}</p>
        </div>
        <span className="rounded-[4px] bg-[#EDF2F8] px-2.5 py-1 font-mono text-[12px] font-semibold text-[#12264A]">
          {incidents.length} event
        </span>
      </div>

      {incidents.length === 0 ? (
        <div className="px-4 py-6 text-[14px] text-[#4E5D73] sm:px-5">
          {emptyText}
        </div>
      ) : (
        <>
          {/* Desktop hairline table */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-[14px]">
              <thead>
                <tr className="border-b border-[#D7E0EC] bg-[#F4F7FB] text-[12px] font-semibold uppercase tracking-wide text-[#4E5D73]">
                  {showCustomerColumn ? (
                    <th scope="col" className="px-4 py-3">
                      Customer
                    </th>
                  ) : null}
                  <th scope="col" className="px-4 py-3">
                    Circuit
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Jenis Event
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Mulai (WIB)
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Selesai (WIB)
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Durasi
                  </th>
                  <th scope="col" className="px-4 py-3">
                    {showExclusionColumn
                      ? "Keterangan & Alasan Pengecualian"
                      : "Keterangan"}
                  </th>
                  {renderIncidentAction ? (
                    <th scope="col" className="px-4 py-3 text-right no-print">
                      Aksi
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E4EBF4]">
                {incidents.map((incident) => {
                  const kindBadge = getKindBadge(incident);
                  return (
                    <tr
                      key={`${incident.circuitId}-${incident.source}-${incident.id}`}
                      className="hover:bg-[#F4F7FB]/60"
                    >
                      {showCustomerColumn ? (
                        <td className="px-4 py-3.5 font-medium text-[#12264A]">
                          {incident.customerName || "-"}
                        </td>
                      ) : null}
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[#12264A]">
                          {incident.circuitLabel}
                        </p>
                        <p className="mt-0.5 font-mono text-[12px] text-[#4E5D73]">
                          Graph #{incident.cactiGraphId}
                        </p>
                      </td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-[4px] px-2 py-0.5 font-mono text-[12px] font-semibold ${kindBadge.pillClass}`}
                        >
                          {kindBadge.label}
                        </span>
                        <p className="mt-1 text-[12px] text-[#4E5D73]">
                          {kindBadge.sourceLabel}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12px] text-[#12264A]">
                        {formatWibDateTime(incident.startedAt)}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12px] text-[#12264A]">
                        {formatWibDateTime(incident.endedAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#12264A]">
                        {formatMinutesLabel(incident.durationMinutes)}
                      </td>
                      <td className="px-4 py-3.5 text-[#12264A]">
                        <p>{incident.message}</p>
                        {incident.exclusionReason ? (
                          <p className="mt-1 text-[12px] font-medium text-[#8E520E]">
                            Alasan: {incident.exclusionReason}
                          </p>
                        ) : null}
                      </td>
                      {renderIncidentAction ? (
                        <td className="px-4 py-3.5 text-right no-print">
                          {renderIncidentAction(incident)}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile stacked cards (390px zero horizontal scroll) */}
          <div className="divide-y divide-[#E4EBF4] md:hidden">
            {incidents.map((incident) => {
              const kindBadge = getKindBadge(incident);
              return (
                <article
                  key={`${incident.circuitId}-${incident.source}-${incident.id}`}
                  className="print-break-inside-avoid space-y-2.5 p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      {showCustomerColumn && incident.customerName ? (
                        <p className="text-[12px] font-semibold text-[#2155A4]">
                          {incident.customerName}
                        </p>
                      ) : null}
                      <h3 className="break-words text-[14px] font-bold text-[#12264A]">
                        {incident.circuitLabel}
                      </h3>
                      <p className="font-mono text-[12px] text-[#4E5D73]">
                        Graph #{incident.cactiGraphId} ({kindBadge.sourceLabel})
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-[4px] px-2 py-0.5 font-mono text-[12px] font-semibold ${kindBadge.pillClass}`}
                    >
                      {kindBadge.label}
                    </span>
                  </div>

                  <p className="text-[14px] text-[#12264A]">
                    {incident.message}
                  </p>
                  {incident.exclusionReason ? (
                    <p className="rounded-[4px] bg-[#FEF5E7] px-2.5 py-1.5 text-[12px] font-medium text-[#8E520E]">
                      Alasan: {incident.exclusionReason}
                    </p>
                  ) : null}

                  <dl className="grid grid-cols-1 gap-1.5 rounded-[6px] border border-[#E4EBF4] bg-[#F4F7FB] p-3 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#4E5D73]">Mulai</dt>
                      <dd className="font-mono text-[#12264A]">
                        {formatWibDateTime(incident.startedAt)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#4E5D73]">Selesai</dt>
                      <dd className="font-mono text-[#12264A]">
                        {formatWibDateTime(incident.endedAt)}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-[#4E5D73]">Durasi</dt>
                      <dd className="font-mono font-semibold text-[#12264A]">
                        {formatMinutesLabel(incident.durationMinutes)}
                      </dd>
                    </div>
                  </dl>

                  {renderIncidentAction ? (
                    <div className="no-print pt-1">
                      {renderIncidentAction(incident)}
                    </div>
                  ) : null}
                </article>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
}

export function SlaIncidentTable({
  reports,
  showCustomerColumn = false,
  renderIncidentAction,
}: SlaIncidentTableProps) {
  if (reports.length === 0) {
    return null;
  }

  const allIncidents: FlattenedSlaIncident[] = reports.flatMap((report) =>
    report.incidents.map((incident) => ({
      ...incident,
      circuitId: report.circuitId,
      circuitLabel: report.label,
      cactiGraphId: report.cactiGraphId,
      customerName: report.customerName,
    }))
  );

  const countedIncidents = allIncidents.filter((item) => item.countsTowardSla);
  const excludedIncidents = allIncidents.filter(
    (item) => !item.countsTowardSla
  );

  return (
    <div className="space-y-6">
      <IncidentSection
        title="Insiden Downtime Dihitung (SLA)"
        subtitle="Alert Link Down otomatis dan catatan downtime manual yang mengurangi persentase SLA bulanan."
        emptyText="Tidak ada insiden downtime yang dihitung SLA pada periode ini."
        testId="sla-counted-incidents"
        incidents={countedIncidents}
        showCustomerColumn={showCustomerColumn}
        showExclusionColumn={false}
        renderIncidentAction={renderIncidentAction}
      />

      <IncidentSection
        title="Maintenance & Event Dikecualikan"
        subtitle="Jadwal maintenance NOC dan insiden yang dikecualikan sehingga tidak memotong persentase SLA."
        emptyText="Tidak ada maintenance atau event dikecualikan pada periode ini."
        testId="sla-excluded-incidents"
        incidents={excludedIncidents}
        showCustomerColumn={showCustomerColumn}
        showExclusionColumn={true}
        renderIncidentAction={renderIncidentAction}
      />
    </div>
  );
}
