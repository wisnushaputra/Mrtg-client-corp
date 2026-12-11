import { z } from "zod";
import {
  apiErrorEnvelopeSchema,
  formatWibDateTime,
  getThresholdVisualStyle,
  thresholdStateSchema,
} from "@/components/mrtg/types";
import {
  type CircuitMonthlySlaReportDto,
  formatMinutesLabel,
  formatSlaMonthLabel,
  getCurrentWibMonth,
  type MonthlySlaReportResultDto,
  slaApiResponseSchema,
} from "@/components/sla/types";
import {
  getTicketCategoryLabel,
  getTicketPriorityBadge,
  getTicketStatusBadge,
  TICKET_STATUS_TABS,
  ticketCategorySchema,
  ticketPrioritySchema,
  ticketReplyDtoSchema,
  ticketStatusSchema,
  type TicketFilterTab,
} from "@/components/tickets/types";

export {
  apiErrorEnvelopeSchema,
  formatMinutesLabel,
  formatSlaMonthLabel,
  formatWibDateTime,
  getCurrentWibMonth,
  getThresholdVisualStyle,
  getTicketCategoryLabel,
  getTicketPriorityBadge,
  getTicketStatusBadge,
  slaApiResponseSchema,
  TICKET_STATUS_TABS,
};
export type {
  CircuitMonthlySlaReportDto,
  MonthlySlaReportResultDto,
  TicketFilterTab,
};

export type AdminTabKey = "customers" | "sla" | "tickets";

export const adminThresholdDtoSchema = z
  .object({
    id: z.string().min(1),
    circuitId: z.string().min(1),
    enabled: z.boolean(),
    minTrafficBps: z.number(),
    minDownSeconds: z.number().int(),
    maxTrafficBps: z.number().nullable(),
    currentState: thresholdStateSchema.default("UNKNOWN"),
    downSince: z.union([z.string(), z.date(), z.null()]).optional(),
    lastSampleAt: z.union([z.string(), z.date(), z.null()]).optional(),
    lastInboundBps: z.number().nullable().optional(),
    lastOutboundBps: z.number().nullable().optional(),
    lastCheckedAt: z.union([z.string(), z.date(), z.null()]).optional(),
    updatedAt: z.union([z.string(), z.date()]).optional(),
  })
  .passthrough();

export type AdminThresholdDto = z.infer<typeof adminThresholdDtoSchema>;

export const adminCircuitDtoSchema = z
  .object({
    id: z.string().min(1),
    customerId: z.string().min(1),
    cactiGraphId: z.number().int(),
    cactiRawTitle: z.string(),
    displayAlias: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    source: z.enum(["SYNCED", "MANUAL_OVERRIDE"]).default("SYNCED"),
    targetSlaPercent: z.number(),
    isActive: z.boolean().default(true),
    threshold: adminThresholdDtoSchema.nullable().optional(),
  })
  .passthrough();

export type AdminCircuitDto = z.infer<typeof adminCircuitDtoSchema>;

export const adminCustomerProfileSchema = z
  .object({
    id: z.string().min(1),
    cactiUsername: z.string().min(1),
    companyName: z.string().nullable().optional(),
    picName: z.string().nullable().optional(),
    picPhone: z.string().nullable().optional(),
    isActive: z.boolean(),
    lastSyncedAt: z.union([z.string(), z.date(), z.null()]).optional(),
  })
  .passthrough();

export const adminCustomerDtoSchema = adminCustomerProfileSchema
  .extend({
    circuits: z.array(adminCircuitDtoSchema).default([]),
    _count: z
      .object({
        circuits: z.number().int(),
        tickets: z.number().int(),
      })
      .default({ circuits: 0, tickets: 0 }),
  })
  .passthrough();

export type AdminCustomerDto = z.infer<typeof adminCustomerDtoSchema>;

export const adminCustomersApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z.array(adminCustomerDtoSchema),
});

export const adminCustomerUpdateResponseSchema = z.object({
  ok: z.literal(true),
  data: adminCustomerProfileSchema,
});

export const adminCircuitResponseSchema = z.object({
  ok: z.literal(true),
  data: adminCircuitDtoSchema,
});

export const adminThresholdResponseSchema = z.object({
  ok: z.literal(true),
  data: adminThresholdDtoSchema,
});

export const adminAlertDtoSchema = z
  .object({
    id: z.string().min(1),
    circuitId: z.string().min(1),
    customerId: z.string().min(1),
    alertType: z.enum(["LINK_DOWN", "HIGH_TRAFFIC"]),
    status: z.enum(["ACTIVE", "RESOLVED"]),
    startedAt: z.union([z.string(), z.date()]),
    triggeredAt: z.union([z.string(), z.date()]).optional(),
    resolvedAt: z.union([z.string(), z.date(), z.null()]).optional(),
    message: z.string(),
    excludedFromSla: z.boolean().default(false),
    slaExclusionReason: z.string().nullable().optional(),
    circuit: z
      .object({
        id: z.string().min(1),
        cactiGraphId: z.number().int(),
        cactiRawTitle: z.string(),
        displayAlias: z.string().nullable().optional(),
        displayName: z.string().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    customer: z
      .object({
        id: z.string().min(1),
        cactiUsername: z.string(),
        companyName: z.string().nullable().optional(),
        picName: z.string().nullable().optional(),
        picPhone: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

export type AdminAlertDto = z.infer<typeof adminAlertDtoSchema>;

export const adminAlertsApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z.array(adminAlertDtoSchema),
});

export const checkNowApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z
    .object({
      checked: z.number().int(),
      openedAlerts: z.number().int(),
      resolvedAlerts: z.number().int(),
      skippedReason: z.string().optional(),
    })
    .passthrough(),
});

export type CheckNowResultDto = z.infer<
  typeof checkNowApiResponseSchema
>["data"];

export const cactiHealthApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z
    .object({
      reachable: z.boolean(),
      statusCode: z.number().int().nullable(),
      latencyMs: z.number(),
    })
    .passthrough(),
});

export type CactiHealthDto = z.infer<
  typeof cactiHealthApiResponseSchema
>["data"];

export const adminTicketDtoSchema = z
  .object({
    id: z.string().min(1),
    ticketCode: z.string().min(1),
    customerId: z.string().min(1),
    circuitId: z.string().nullable().optional(),
    category: ticketCategorySchema,
    priority: ticketPrioritySchema,
    status: ticketStatusSchema,
    subject: z.string(),
    description: z.string(),
    picContact: z.string(),
    createdAt: z.union([z.string(), z.date()]),
    updatedAt: z.union([z.string(), z.date()]).optional(),
    resolvedAt: z.union([z.string(), z.date(), z.null()]).optional(),
    customer: z
      .object({
        id: z.string().min(1),
        cactiUsername: z.string(),
        companyName: z.string().nullable().optional(),
        picName: z.string().nullable().optional(),
        picPhone: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    circuit: z
      .object({
        id: z.string().min(1),
        cactiGraphId: z.number().int(),
        cactiRawTitle: z.string(),
        displayAlias: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    replies: z.array(ticketReplyDtoSchema).default([]),
  })
  .passthrough();

export type AdminTicketDto = z.infer<typeof adminTicketDtoSchema>;

export const adminTicketsApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z.array(adminTicketDtoSchema),
});

export const adminTicketDetailApiResponseSchema = z.object({
  ok: z.literal(true),
  data: adminTicketDtoSchema,
});

export const manualSlaEventFormSchema = z
  .object({
    circuitId: z.string().trim().min(1, "Pilih circuit terlebih dahulu."),
    eventType: z.enum(["DOWNTIME", "MAINTENANCE"]),
    startedAtIso: z
      .string()
      .datetime({ offset: true, message: "Format waktu mulai tidak valid." }),
    endedAtIso: z
      .string()
      .datetime({ offset: true, message: "Format waktu selesai tidak valid." }),
    reason: z
      .string()
      .trim()
      .min(3, "Alasan atau catatan NOC minimal 3 karakter.")
      .max(500, "Alasan maksimal 500 karakter."),
  })
  .refine((d) => Date.parse(d.endedAtIso) > Date.parse(d.startedAtIso), {
    message: "Waktu selesai harus lebih besar dari waktu mulai.",
    path: ["endedAtIso"],
  });

export function parseAdminTab(rawTab: string | null | undefined): AdminTabKey {
  if (rawTab === "sla") {
    return "sla";
  }
  if (rawTab === "tickets") {
    return "tickets";
  }
  return "customers";
}

export function resolveAdminCustomerName(customer: {
  companyName?: string | null;
  cactiUsername: string;
}): string {
  const company = customer.companyName?.trim();
  return company && company.length > 0 ? company : customer.cactiUsername;
}

export function resolveAdminCircuitName(circuit: {
  displayAlias?: string | null;
  cactiRawTitle: string;
}): string {
  const alias = circuit.displayAlias?.trim();
  return alias && alias.length > 0 ? alias : circuit.cactiRawTitle;
}

export function buildAdminSlaFetchUrl(
  month: string,
  customerId?: string
): string {
  const params = new URLSearchParams();
  params.set("month", month);
  const trimmedCustomerId = customerId?.trim();
  if (trimmedCustomerId) {
    params.set("customerId", trimmedCustomerId);
  }
  return `/api/admin/sla?${params.toString()}`;
}

export function buildAdminSlaExportUrl(
  month: string,
  customerId?: string
): string {
  const params = new URLSearchParams();
  params.set("month", month);
  const trimmedCustomerId = customerId?.trim();
  if (trimmedCustomerId) {
    params.set("customerId", trimmedCustomerId);
  }
  params.set("format", "csv");
  return `/api/admin/sla/export?${params.toString()}`;
}

export function formatWibDatetimeLocalToOffsetIso(localValue: string): string {
  const trimmed = localValue.trim();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+07:00`;
  }
  return trimmed;
}

export function formatUtcDateToWibLocalInput(date: Date): string {
  const wibOffsetMs = 7 * 60 * 60 * 1000;
  const shifted = new Date(date.getTime() + wibOffsetMs);
  const yyyy = String(shifted.getUTCFullYear()).padStart(4, "0");
  const mm = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(shifted.getUTCDate()).padStart(2, "0");
  const hh = String(shifted.getUTCHours()).padStart(2, "0");
  const min = String(shifted.getUTCMinutes()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${min}`;
}
