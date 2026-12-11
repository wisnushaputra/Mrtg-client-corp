import type { CircuitMonthlySlaReport } from "./calculator";

const FORMULA_TRIGGER_PREFIX = /^[=+\-@\t\r]/;
const CSV_QUOTE_REQUIRED = /[",\r\n]/;

/**
 * Neutralizes spreadsheet CSV formula injection (=, +, -, @, tab, CR) and applies
 * RFC 4180 quoting when values contain commas, quotes, or newlines.
 */
export function escapeCsvCell(
  value: string | number | boolean | null | undefined
): string {
  if (value === null || value === undefined) {
    return "";
  }

  let cell = String(value);
  if (
    FORMULA_TRIGGER_PREFIX.test(cell) ||
    FORMULA_TRIGGER_PREFIX.test(cell.trimStart())
  ) {
    cell = `'${cell}`;
  }

  if (CSV_QUOTE_REQUIRED.test(cell)) {
    return `"${cell.replace(/"/g, '""')}"`;
  }

  return cell;
}

function formatTargetStatus(row: CircuitMonthlySlaReport): string {
  if (!row.hasData || row.meetsTarget === null) {
    return "Belum Ada Data";
  }
  return row.meetsTarget ? "Memenuhi Target" : "Di Bawah Target";
}

/**
 * Formats monthly SLA report rows into a UTF-8 CSV document with safe cell escaping.
 */
export function formatSlaCsv(
  reportRows: ReadonlyArray<CircuitMonthlySlaReport>
): string {
  const headers = [
    "Bulan",
    "Customer",
    "Circuit",
    "Cacti Graph ID",
    "Target SLA (%)",
    "Uptime SLA (%)",
    "Downtime (Menit)",
    "Maintenance/Dikecualikan (Menit)",
    "Status Target",
  ];

  const lines = [headers.map((header) => escapeCsvCell(header)).join(",")];

  for (const row of reportRows) {
    const slaValue =
      row.hasData && row.slaPercent !== null
        ? row.slaPercent.toFixed(2)
        : "Belum Ada Data";

    const cells = [
      row.month,
      row.customerName ?? "",
      row.label,
      row.cactiGraphId,
      row.targetSlaPercent.toFixed(2),
      slaValue,
      row.totalDowntimeMinutes,
      row.excludedMinutes,
      formatTargetStatus(row),
    ];

    lines.push(cells.map((cell) => escapeCsvCell(cell)).join(","));
  }

  return lines.join("\r\n");
}
