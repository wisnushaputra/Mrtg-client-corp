import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { addAdminTicketReply } from "@/services/tickets/service";

const createAdminReplyBodySchema = z.object({
  message: z.string().trim().min(1).max(2000),
  nextStatus: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED"]).optional(),
});

export async function POST(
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

  const parsed = createAdminReplyBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Data balasan tiket tidak valid.",
      400
    );
  }

  const { id } = await context.params;
  if (!id || !id.trim()) {
    return errorJson("TICKET_NOT_FOUND", "Tiket tidak ditemukan.", 404);
  }

  const adminName =
    auth.session.adminUser?.name?.trim() || auth.session.adminUserId;

  try {
    const updated = await addAdminTicketReply(
      id.trim(),
      adminName,
      parsed.data.message,
      parsed.data.nextStatus
    );
    return okJson(updated, 201);
  } catch (error) {
    if (error instanceof Error && error.message === "TICKET_NOT_FOUND") {
      return errorJson("TICKET_NOT_FOUND", "Tiket tidak ditemukan.", 404);
    }
    throw error;
  }
}
