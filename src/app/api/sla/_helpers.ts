import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { errorJson } from "@/lib/http";
import type { CircuitMonthlySlaReport } from "@/services/sla/calculator";
import { formatSlaCsv } from "@/services/sla/csv";

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export interface ParsedSlaQuery {
  month: string;
  circuitId: string | undefined;
  customerId: string | undefined;
}

/**
 * Formats the current date in Asia/Jakarta (WIB, UTC+7) as YYYY-MM.
 */
export function getCurrentWibMonth(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = String(wib.getUTCFullYear()).padStart(4, "0");
  const month = String(wib.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

/**
 * Parses SLA query parameters and optionally validates format=csv for export endpoints.
 */
export function parseSlaQuery(
  request: Request,
  options?: { validateCsvFormat?: boolean }
):
  | { ok: true; data: ParsedSlaQuery }
  | { ok: false; response: NextResponse } {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return {
      ok: false,
      response: errorJson("INVALID_QUERY", "Parameter query tidak valid.", 400),
    };
  }

  if (options?.validateCsvFormat) {
    const rawFormat = url.searchParams.get("format");
    const format = rawFormat === null ? "csv" : rawFormat;
    if (format !== "csv") {
      return {
        ok: false,
        response: errorJson("VALIDATION_ERROR", "Format ekspor harus csv.", 400),
      };
    }
  }

  const rawMonth = url.searchParams.get("month");
  const rawCircuitId = url.searchParams.get("circuitId");
  const rawCustomerId = url.searchParams.get("customerId");

  return {
    ok: true,
    data: {
      month: rawMonth === null ? getCurrentWibMonth() : rawMonth,
      circuitId: rawCircuitId === null ? undefined : rawCircuitId,
      customerId: rawCustomerId === null ? undefined : rawCustomerId,
    },
  };
}

/**
 * Maps domain and Zod validation errors thrown by SLA services into HTTP JSON responses.
 */
export function mapSlaServiceError(error: unknown): NextResponse | null {
  if (error instanceof ZodError) {
    return errorJson(
      "VALIDATION_ERROR",
      error.issues[0]?.message ?? "Parameter SLA tidak valid.",
      400
    );
  }

  if (!(error instanceof Error)) {
    return null;
  }

  switch (error.message) {
    case "FUTURE_MONTH_NOT_ALLOWED":
      return errorJson(
        "FUTURE_MONTH_NOT_ALLOWED",
        "Bulan SLA tidak boleh melebihi bulan berjalan.",
        400
      );
    case "INVALID_MONTH":
      return errorJson("INVALID_MONTH", "Format bulan harus YYYY-MM.", 400);
    case "INVALID_TIME_RANGE":
      return errorJson(
        "VALIDATION_ERROR",
        "endedAt harus lebih besar dari startedAt.",
        400
      );
    case "CIRCUIT_NOT_FOUND":
      return errorJson("CIRCUIT_NOT_FOUND", "Sirkuit tidak ditemukan.", 404);
    case "ALERT_NOT_FOUND":
      return errorJson("ALERT_NOT_FOUND", "Alert tidak ditemukan.", 404);
    default:
      return null;
  }
}

/**
 * Builds a downloadable CSV attachment response with formula-neutralized cells.
 */
export function buildSlaCsvResponse(
  month: string,
  reports: ReadonlyArray<CircuitMonthlySlaReport>
): NextResponse {
  const csvBody = formatSlaCsv(reports);
  return new NextResponse(csvBody, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="passnet-sla-${month}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
