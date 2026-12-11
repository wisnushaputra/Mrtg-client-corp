import { errorJson, okJson } from "@/lib/http";
import { requireCustomerSession } from "@/services/auth/session";
import { getCustomerTicketDetail } from "@/services/tickets/service";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  const { id } = await context.params;

  let ticket;
  try {
    ticket = await getCustomerTicketDetail(auth.session.customerId, id);
  } catch (error) {
    if (error instanceof Error && error.message === "TICKET_NOT_FOUND") {
      return errorJson("TICKET_NOT_FOUND", "Tiket tidak ditemukan.", 404);
    }
    throw error;
  }

  if (!ticket) {
    return errorJson("TICKET_NOT_FOUND", "Tiket tidak ditemukan.", 404);
  }

  return okJson(ticket);
}
