import {
  type CircuitMonthlySlaReportDto,
  formatMinutesLabel,
  getSlaTargetBadge,
} from "./types";

export interface SlaSummaryTableProps {
  reports: ReadonlyArray<CircuitMonthlySlaReportDto>;
  showCustomerColumn?: boolean;
}

function formatPercent(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return "Belum Ada Data";
  }
  return `${value.toFixed(2)}%`;
}

export function SlaSummaryTable({
  reports,
  showCustomerColumn = false,
}: SlaSummaryTableProps) {
  if (reports.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Ringkasan SLA Bulanan per Circuit"
      className="print-break-inside-avoid rounded-[8px] border border-[#D7E0EC] bg-white"
    >
      <div className="border-b border-[#D7E0EC] px-4 py-3 sm:px-5">
        <h2 className="font-heading text-[18px] font-bold text-[#12264A]">
          Ringkasan SLA per Circuit
        </h2>
        <p className="mt-0.5 text-[12px] text-[#4E5D73]">
          Kalkulasi downtime portal WIB (interval otomatis dan manual yang
          dihitung SLA digabung tanpa duplikasi).
        </p>
      </div>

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
              <th scope="col" className="px-4 py-3 text-right">
                Target SLA
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Uptime SLA
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Downtime Dihitung
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Maintenance Dikecualikan
              </th>
              <th scope="col" className="px-4 py-3 text-right">
                Status Target
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E4EBF4]">
            {reports.map((report) => {
              const badge = getSlaTargetBadge(
                report.hasData,
                report.meetsTarget
              );
              const uptimeDisplay = report.hasData
                ? formatPercent(report.slaPercent)
                : "Belum Ada Data";

              return (
                <tr key={report.circuitId} className="hover:bg-[#F4F7FB]/60">
                  {showCustomerColumn ? (
                    <td className="px-4 py-3.5 font-medium text-[#12264A]">
                      {report.customerName || "-"}
                    </td>
                  ) : null}
                  <td className="px-4 py-3.5">
                    <p className="font-semibold text-[#12264A]">
                      {report.label}
                    </p>
                    <p className="mt-0.5 font-mono text-[12px] text-[#4E5D73]">
                      Graph #{report.cactiGraphId}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#4E5D73]">
                    {report.targetSlaPercent.toFixed(2)}%
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-semibold tabular-nums text-[#12264A]">
                    {uptimeDisplay}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#12264A]">
                    {formatMinutesLabel(report.totalDowntimeMinutes)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono tabular-nums text-[#4E5D73]">
                    {formatMinutesLabel(report.excludedMinutes)}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <span
                      className={`inline-flex items-center rounded-[4px] px-2.5 py-1 text-[12px] font-semibold ${badge.pillClass}`}
                    >
                      {badge.label}
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile stacked cards (390px zero horizontal scroll) */}
      <div className="divide-y divide-[#E4EBF4] md:hidden">
        {reports.map((report) => {
          const badge = getSlaTargetBadge(report.hasData, report.meetsTarget);
          const uptimeDisplay = report.hasData
            ? formatPercent(report.slaPercent)
            : "Belum Ada Data";

          return (
            <article
              key={report.circuitId}
              className="print-break-inside-avoid space-y-3 p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  {showCustomerColumn && report.customerName ? (
                    <p className="text-[12px] font-semibold text-[#2155A4]">
                      {report.customerName}
                    </p>
                  ) : null}
                  <h3 className="break-words text-[14px] font-bold text-[#12264A]">
                    {report.label}
                  </h3>
                  <p className="mt-0.5 font-mono text-[12px] text-[#4E5D73]">
                    Graph #{report.cactiGraphId}
                  </p>
                </div>
                <span
                  className={`shrink-0 rounded-[4px] px-2.5 py-1 text-[12px] font-semibold ${badge.pillClass}`}
                >
                  {badge.label}
                </span>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 rounded-[6px] border border-[#E4EBF4] bg-[#F4F7FB] p-3 text-[12px]">
                <div>
                  <dt className="text-[#4E5D73]">Target SLA</dt>
                  <dd className="mt-0.5 font-mono text-[14px] font-semibold tabular-nums text-[#12264A]">
                    {report.targetSlaPercent.toFixed(2)}%
                  </dd>
                </div>
                <div>
                  <dt className="text-[#4E5D73]">Uptime SLA</dt>
                  <dd className="mt-0.5 font-mono text-[14px] font-bold tabular-nums text-[#12264A]">
                    {uptimeDisplay}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#4E5D73]">Downtime Dihitung</dt>
                  <dd className="mt-0.5 font-mono font-medium tabular-nums text-[#12264A]">
                    {formatMinutesLabel(report.totalDowntimeMinutes)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#4E5D73]">Maintenance Dikecualikan</dt>
                  <dd className="mt-0.5 font-mono font-medium tabular-nums text-[#4E5D73]">
                    {formatMinutesLabel(report.excludedMinutes)}
                  </dd>
                </div>
              </dl>
            </article>
          );
        })}
      </div>
    </section>
  );
}
