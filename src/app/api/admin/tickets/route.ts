import { z } from "zod";
import { errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { listAdminTickets } from "@/services/tickets/service";

const ticketStatusQuerySchema = z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]);

export async function GET(request: Request) {
  const auth = await requireAdminSession();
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

  const tickets = await listAdminTickets(statusFilter);
  return okJson(tickets);
}
