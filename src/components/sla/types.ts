import { z } from "zod";
import {
  apiErrorEnvelopeSchema,
  formatWibDateTime,
} from "@/components/mrtg/types";

export { apiErrorEnvelopeSchema, formatWibDateTime };

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export const slaIncidentItemSchema = z
  .object({
    id: z.string().min(1),
    source: z.enum(["ALERT", "MANUAL"]),
    kind: z.enum(["LINK_DOWN", "DOWNTIME", "MAINTENANCE"]),
    countsTowardSla: z.boolean(),
    excludedFromSla: z.boolean(),
    startedAt: z.union([z.string(), z.date()]),
    endedAt: z.union([z.string(), z.date()]),
    originalStartedAt: z.union([z.string(), z.date()]),
    originalEndedAt: z.union([z.string(), z.date(), z.null()]),
    durationSeconds: z.number(),
    durationMinutes: z.number(),
    message: z.string(),
    exclusionReason: z.string().nullable(),
  })
  .passthrough();

export type SlaIncidentItemDto = z.infer<typeof slaIncidentItemSchema>;

export const circuitMonthlySlaReportSchema = z
  .object({
    month: z.string().min(1),
    windowStart: z.union([z.string(), z.date()]),
    windowEnd: z.union([z.string(), z.date()]),
    totalWindowSeconds: z.number(),
    circuitId: z.string().min(1),
    customerId: z.string().optional(),
    customerName: z.string().nullable().optional(),
    label: z.string(),
    cactiGraphId: z.number().int(),
    targetSlaPercent: z.number(),
    hasData: z.boolean(),
    slaPercent: z.number().nullable(),
    meetsTarget: z.boolean().nullable(),
    totalDowntimeSeconds: z.number(),
    totalDowntimeMinutes: z.number(),
    excludedMinutes: z.number(),
    incidents: z.array(slaIncidentItemSchema),
  })
  .passthrough();

export type CircuitMonthlySlaReportDto = z.infer<
  typeof circuitMonthlySlaReportSchema
>;

export const monthlySlaReportResultSchema = z
  .object({
    month: z.string().min(1),
    windowStart: z.union([z.string(), z.date()]),
    windowEnd: z.union([z.string(), z.date()]),
    totalWindowSeconds: z.number(),
    reports: z.array(circuitMonthlySlaReportSchema),
  })
  .passthrough();

export type MonthlySlaReportResultDto = z.infer<
  typeof monthlySlaReportResultSchema
>;

export const slaApiResponseSchema = z.object({
  ok: z.literal(true),
  data: monthlySlaReportResultSchema,
});

export function getCurrentWibMonth(now: Date = new Date()): string {
  const wib = new Date(now.getTime() + WIB_OFFSET_MS);
  const year = String(wib.getUTCFullYear()).padStart(4, "0");
  const month = String(wib.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

export function formatSlaMonthLabel(month: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month.trim());
  if (!match) {
    return month;
  }
  const date = new Date(`${match[1]}-${match[2]}-01T00:00:00+07:00`);
  return new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    month: "long",
    year: "numeric",
  }).format(date);
}

export function formatMinutesLabel(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return "0 menit";
  }
  if (Number.isInteger(minutes)) {
    return `${minutes} menit`;
  }
  return `${minutes.toFixed(2)} menit`;
}

export function buildSlaFetchUrl(month: string, circuitId?: string): string {
  const params = new URLSearchParams();
  params.set("month", month);
  const trimmedCircuitId = circuitId?.trim();
  if (trimmedCircuitId) {
    params.set("circuitId", trimmedCircuitId);
  }
  return `/api/sla?${params.toString()}`;
}

export function buildSlaExportUrl(month: string, circuitId?: string): string {
  const params = new URLSearchParams();
  params.set("month", month);
  const trimmedCircuitId = circuitId?.trim();
  if (trimmedCircuitId) {
    params.set("circuitId", trimmedCircuitId);
  }
  params.set("format", "csv");
  return `/api/sla/export?${params.toString()}`;
}

export function getSlaTargetBadge(
  hasData: boolean,
  meetsTarget: boolean | null
): {
  label: string;
  pillClass: string;
} {
  if (!hasData || meetsTarget === null) {
    return {
      label: "Belum Ada Data",
      pillClass: "bg-[#EDF2F8] text-[#4E5D73]",
    };
  }
  if (meetsTarget) {
    return {
      label: "Memenuhi Target",
      pillClass: "bg-[#EAF6F1] text-[#1B6B4F]",
    };
  }
  return {
    label: "Di Bawah Target",
    pillClass: "bg-[#FDEEEF] text-[#B4232C]",
  };
}
