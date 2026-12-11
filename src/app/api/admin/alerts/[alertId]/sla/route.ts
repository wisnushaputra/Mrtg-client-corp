import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { setAlertSlaExclusion } from "@/services/sla/service";
import { mapSlaServiceError } from "../../../../sla/_helpers";

const patchAlertSlaSchema = z.object({
  excludedFromSla: z.boolean(),
  slaExclusionReason: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ alertId: string }> }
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

  const parsed = patchAlertSlaSchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Data SLA alert tidak valid.",
      400
    );
  }

  const { alertId } = await context.params;

  try {
    const updated = await setAlertSlaExclusion(alertId, parsed.data);
    return okJson(updated);
  } catch (error) {
    const mapped = mapSlaServiceError(error);
    if (mapped) {
      return mapped;
    }
    throw error;
  }
}
