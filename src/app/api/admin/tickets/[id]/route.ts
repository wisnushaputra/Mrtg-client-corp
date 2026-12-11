import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { updateAdminTicketStatus } from "@/services/tickets/service";

const updateTicketStatusBodySchema = z.object({
  status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  if (!assertSameOrigin(request)) {
    return errorJson("FORBIDDEN", "Permintaan lintas situs ditolak.", 403);
  }

  const auth = await requireAdminSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return errorJson("VALIDATION_ERROR", "Format JSON tidak valid.", 400);
  }

  const parsed = updateTicketStatusBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Status tiket tidak valid.",
      400
    );
  }

  const { id } = await context.params;
  if (!id || !id.trim()) {
    return errorJson("TICKET_NOT_FOUND", "Tiket tidak ditemukan.", 404);
  }

  try {
    const updated = await updateAdminTicketStatus(id.trim(), parsed.data.status);
    return okJson(updated);
  } catch (error) {
    if (error instanceof Error && error.message === "TICKET_NOT_FOUND") {
      return errorJson("TICKET_NOT_FOUND", "Tiket tidak ditemukan.", 404);
    }
    throw error;
  }
}
