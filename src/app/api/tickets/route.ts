import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireCustomerSession } from "@/services/auth/session";
import {
  createCustomerTicket,
  listCustomerTickets,
} from "@/services/tickets/service";

const ticketStatusQuerySchema = z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]);

const createTicketBodySchema = z.object({
  circuitId: z.string().trim().min(1).optional(),
  category: z.enum([
    "LINK_DOWN",
    "SLOW_CONNECTION",
    "PACKET_LOSS",
    "GRAPH_ISSUE",
    "OTHER",
  ]),
  priority: z.enum(["NORMAL", "URGENT"]),
  subject: z.string().trim().min(5).max(160),
  description: z.string().trim().min(10).max(2000),
  picContact: z.string().trim().min(6).max(60),
});

export async function GET(request: Request) {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  let rawStatus: string | null;
  try {
    const url = new URL(request.url);
    rawStatus = url.searchParams.get("status");
  } catch {
    return errorJson("INVALID_QUERY", "Parameter query tidak valid.", 400);
  }

  let statusFilter: z.infer<typeof ticketStatusQuerySchema> | undefined;
  if (rawStatus !== null) {
    const parsedStatus = ticketStatusQuerySchema.safeParse(rawStatus);
    if (!parsedStatus.success) {
      return errorJson(
        "INVALID_QUERY",
        "Parameter status harus berupa OPEN, IN_PROGRESS, atau RESOLVED.",
        400
      );
    }
    statusFilter = parsedStatus.data;
  }

  const tickets = await listCustomerTickets(
    auth.session.customerId,
    statusFilter
  );
  return okJson(tickets);
}

export async function POST(request: Request) {
  if (!assertSameOrigin(request)) {
    return errorJson("FORBIDDEN", "Permintaan lintas situs ditolak.", 403);
  }

  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return errorJson("VALIDATION_ERROR", "Format JSON tidak valid.", 400);
  }

  const parsed = createTicketBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Data tiket tidak valid.",
      400
    );
  }

  try {
    const created = await createCustomerTicket({
      customerId: auth.session.customerId,
      circuitId: parsed.data.circuitId,
      category: parsed.data.category,
      priority: parsed.data.priority,
      subject: parsed.data.subject,
      description: parsed.data.description,
      picContact: parsed.data.picContact,
    });
    return okJson(created, 201);
  } catch (error) {
    if (error instanceof Error && error.message === "CIRCUIT_NOT_FOUND") {
      return errorJson("CIRCUIT_NOT_FOUND", "Sirkuit tidak ditemukan.", 404);
    }
    throw error;
  }
}
