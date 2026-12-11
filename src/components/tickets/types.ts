import { z } from "zod";
import {
  apiErrorEnvelopeSchema,
  circuitsApiResponseSchema,
  customerCircuitDtoSchema,
  type CustomerCircuitDto,
  formatWibDateTime,
  resolveCircuitDisplayName,
} from "@/components/mrtg/types";

export {
  apiErrorEnvelopeSchema,
  circuitsApiResponseSchema,
  customerCircuitDtoSchema,
  formatWibDateTime,
  resolveCircuitDisplayName,
};
export type { CustomerCircuitDto };

export const ticketCategorySchema = z.enum([
  "LINK_DOWN",
  "SLOW_CONNECTION",
  "PACKET_LOSS",
  "GRAPH_ISSUE",
  "OTHER",
]);
export type TicketCategoryValue = z.infer<typeof ticketCategorySchema>;

export const ticketPrioritySchema = z.enum(["NORMAL", "URGENT"]);
export type TicketPriorityValue = z.infer<typeof ticketPrioritySchema>;

export const ticketStatusSchema = z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]);
export type TicketStatusValue = z.infer<typeof ticketStatusSchema>;

export type TicketFilterTab = "ALL" | TicketStatusValue;

export const ticketReplyDtoSchema = z
  .object({
    id: z.string().min(1),
    ticketId: z.string().min(1),
    authorRole: z.enum(["ADMIN", "CUSTOMER"]),
    authorName: z.string(),
    message: z.string(),
    createdAt: z.union([z.string(), z.date()]),
  })
  .passthrough();

export type TicketReplyDto = z.infer<typeof ticketReplyDtoSchema>;

export const ticketCircuitSummarySchema = z
  .object({
    id: z.string().min(1),
    cactiGraphId: z.number().int(),
    cactiRawTitle: z.string(),
    displayAlias: z.string().nullable().optional(),
  })
  .passthrough();

export const ticketDtoSchema = z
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
    circuit: ticketCircuitSummarySchema.nullable().optional(),
    replies: z.array(ticketReplyDtoSchema).default([]),
  })
  .passthrough();

export type TicketDto = z.infer<typeof ticketDtoSchema>;

export const ticketsListApiResponseSchema = z.object({
  ok: z.literal(true),
  data: z.array(ticketDtoSchema),
});

export const ticketDetailApiResponseSchema = z.object({
  ok: z.literal(true),
  data: ticketDtoSchema,
});

export const createTicketFormSchema = z.object({
  circuitId: z.string().trim().optional(),
  category: ticketCategorySchema,
  priority: ticketPrioritySchema,
  subject: z
    .string()
    .trim()
    .min(5, "Judul singkat kendala minimal 5 karakter.")
    .max(160, "Judul singkat kendala maksimal 160 karakter."),
  picContact: z
    .string()
    .trim()
    .min(6, "Nomor PIC minimal 6 karakter.")
    .max(60, "Nomor PIC maksimal 60 karakter."),
  description: z
    .string()
    .trim()
    .min(10, "Detail kendala minimal 10 karakter.")
    .max(2000, "Detail kendala maksimal 2000 karakter."),
});

export const TICKET_CATEGORY_OPTIONS: ReadonlyArray<{
  value: TicketCategoryValue;
  label: string;
}> = [
  { value: "LINK_DOWN", label: "Link Down / Putus Total" },
  { value: "SLOW_CONNECTION", label: "Koneksi Lambat" },
  { value: "PACKET_LOSS", label: "Packet Loss / Putus-Putus" },
  { value: "GRAPH_ISSUE", label: "Grafik MRTG Bermasalah" },
  { value: "OTHER", label: "Lainnya" },
];

export const TICKET_STATUS_TABS: ReadonlyArray<{
  value: TicketFilterTab;
  label: string;
}> = [
  { value: "ALL", label: "Semua" },
  { value: "OPEN", label: "Terbuka" },
  { value: "IN_PROGRESS", label: "Diproses" },
  { value: "RESOLVED", label: "Selesai" },
];

export function getTicketCategoryLabel(category: TicketCategoryValue): string {
  const matched = TICKET_CATEGORY_OPTIONS.find((item) => item.value === category);
  return matched ? matched.label : category;
}

export function getTicketStatusBadge(status: TicketStatusValue): {
  label: string;
  pillClass: string;
} {
  switch (status) {
    case "OPEN":
      return {
        label: "Terbuka",
        pillClass: "bg-[#FDEEEF] text-[#B4232C]",
      };
    case "IN_PROGRESS":
      return {
        label: "Diproses NOC",
        pillClass: "bg-[#FEF5E7] text-[#8E520E]",
      };
    case "RESOLVED":
      return {
        label: "Selesai",
        pillClass: "bg-[#EAF6F1] text-[#1B6B4F]",
      };
  }
}

export function getTicketPriorityBadge(priority: TicketPriorityValue): {
  label: string;
  pillClass: string;
} {
  if (priority === "URGENT") {
    return {
      label: "Mendesak (Down)",
      pillClass: "bg-[#FDEEEF] text-[#B4232C]",
    };
  }
  return {
    label: "Normal",
    pillClass: "bg-[#EDF2F8] text-[#4E5D73]",
  };
}
