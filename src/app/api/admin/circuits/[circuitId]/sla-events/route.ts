import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { createManualSlaEvent } from "@/services/sla/service";
import { mapSlaServiceError } from "../../../../sla/_helpers";

const createManualSlaEventBodySchema = z
  .object({
    eventType: z.enum(["DOWNTIME", "MAINTENANCE"]),
    startedAt: z.string().datetime({ offset: true }),
    endedAt: z.string().datetime({ offset: true }),
    countsTowardSla: z.boolean().optional(),
    reason: z.string().trim().min(3).max(500),
  })
  .refine(
    (data) => Date.parse(data.endedAt) > Date.parse(data.startedAt),
    {
      message: "endedAt harus lebih besar dari startedAt.",
      path: ["endedAt"],
    }
  );

export async function POST(
  request: Request,
  context: { params: Promise<{ circuitId: string }> }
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

  const parsed = createManualSlaEventBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Data event SLA tidak valid.",
      400
    );
  }

  const { circuitId } = await context.params;

  try {
    const created = await createManualSlaEvent({
      circuitId,
      eventType: parsed.data.eventType,
      startedAt: parsed.data.startedAt,
      endedAt: parsed.data.endedAt,
      ...(parsed.data.countsTowardSla !== undefined
        ? { countsTowardSla: parsed.data.countsTowardSla }
        : {}),
      reason: parsed.data.reason,
      createdByAdminId: auth.session.adminUserId,
    });
    return okJson(created, 201);
  } catch (error) {
    const mapped = mapSlaServiceError(error);
    if (mapped) {
      return mapped;
    }
    throw error;
  }
}
