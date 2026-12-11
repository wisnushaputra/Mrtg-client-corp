import { z } from "zod";

export type GraphRange = "daily" | "weekly" | "30d";

export const thresholdStateSchema = z.enum([
  "UNKNOWN",
  "UP",
  "SUSPECT",
  "DOWN",
]);

export type ThresholdStateValue = z.infer<typeof thresholdStateSchema>;

export const circuitThresholdDtoSchema = z
  .object({
    currentState: thresholdStateSchema.default("UNKNOWN"),
    minTrafficBps: z.number().optional(),
    minDownSeconds: z.number().optional(),
    downSince: z.union([z.string(), z.date(), z.null()]).optional(),
    lastCheckedAt: z.union([z.string(), z.date(), z.null()]).optional(),
  })
  .passthrough();

export const customerCircuitDtoSchema = z
  .object({
    id: z.string().min(1),
    customerId: z.string().min(1),
    cactiGraphId: z.number().int(),
    cactiRawTitle: z.string(),
    displayAlias: z.string().nullable().optional(),
    description: z.string().nullable().optional(),
    targetSlaPercent: z.number().optional(),
    isActive: z.boolean().optional(),
    threshold: circuitThresholdDtoSchema.nullable().optional(),
  })
  .passthrough();

export type CustomerCircuitDto = z.infer<typeof customerCircuitDtoSchema>;

export const circuitAlertDtoSchema = z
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
  })
  .passthrough();

export type CircuitAlertDto = z.infer<typeof circuitAlertDtoSchema>;

export const circuitsApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z.array(customerCircuitDtoSchema),
});

export const alertsApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z.array(circuitAlertDtoSchema),
});

export const apiErrorEnvelopeSchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.string().optional(),
    message: z.string().optional(),
  }),
});

export const GRAPH_RANGE_OPTIONS: ReadonlyArray<{
  value: GraphRange;
  label: string;
  shortLabel: string;
}> = [
  { value: "daily", label: "Per Hari (24 Jam)", shortLabel: "24 Jam" },
  { value: "weekly", label: "Per Minggu (7 Hari)", shortLabel: "7 Hari" },
  { value: "30d", label: "30 Hari", shortLabel: "30 Hari" },
];

export function resolveCircuitDisplayName(
  circuit: Pick<CustomerCircuitDto, "displayAlias" | "cactiRawTitle">
): string {
  const alias = circuit.displayAlias?.trim();
  return alias && alias.length > 0 ? alias : circuit.cactiRawTitle;
}

export function buildGraphImageUrl(
  circuitId: string,
  range: GraphRange,
  cacheBust: number | null
): string {
  const base = `/api/graphs/${encodeURIComponent(circuitId)}?range=${range}`;
  return cacheBust !== null ? `${base}&t=${cacheBust}` : base;
}

export function formatWibDateTime(value: string | Date): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "-";
  }
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return `${formatted} WIB`;
}

export function getThresholdVisualStyle(state: ThresholdStateValue): {
  label: string;
  dotClass: string;
  badgeClass: string;
} {
  switch (state) {
    case "UP":
      return {
        label: "UP",
        dotClass: "bg-[#1B6B4F]",
        badgeClass: "bg-[#EAF6F1] text-[#1B6B4F]",
      };
    case "SUSPECT":
      return {
        label: "SUSPECT",
        dotClass: "bg-[#8E520E]",
        badgeClass: "bg-[#FEF5E7] text-[#8E520E]",
      };
    case "DOWN":
      return {
        label: "DOWN",
        dotClass: "bg-[#B4232C]",
        badgeClass: "bg-[#FDEEEF] text-[#B4232C]",
      };
    default:
      return {
        label: "UNKNOWN",
        dotClass: "bg-[#7A8CA5]",
        badgeClass: "bg-[#EDF2F8] text-[#4E5D73]",
      };
  }
}
