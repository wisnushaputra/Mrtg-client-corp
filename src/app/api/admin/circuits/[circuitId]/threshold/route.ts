import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import {
  updateCircuitThreshold,
  updateCircuitThresholdSchema,
} from "@/services/monitoring/service";

export async function PATCH(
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

  const parsed = updateCircuitThresholdSchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Konfigurasi threshold tidak valid.",
      400
    );
  }

  const { circuitId } = await context.params;

  try {
    const updated = await updateCircuitThreshold(circuitId, parsed.data);
    return okJson(updated);
  } catch (error) {
    if (error instanceof Error && error.message === "CIRCUIT_NOT_FOUND") {
      return errorJson("CIRCUIT_NOT_FOUND", "Sirkuit tidak ditemukan.", 404);
    }
    if (error instanceof Error && error.message === "INVALID_THRESHOLD_RANGE") {
      return errorJson(
        "VALIDATION_ERROR",
        "maxTrafficBps harus lebih besar dari minTrafficBps.",
        400
      );
    }
    throw error;
  }
}
