import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { updateCircuitById } from "@/services/customers/service";

const updateCircuitBodySchema = z.object({
  displayAlias: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  targetSlaPercent: z.number().finite().min(90).max(100).optional(),
  isActive: z.boolean().optional(),
});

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

  const parsed = updateCircuitBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Data sirkuit tidak valid.",
      400
    );
  }

  const { circuitId } = await context.params;
  if (!circuitId || !circuitId.trim()) {
    return errorJson("CIRCUIT_NOT_FOUND", "Sirkuit tidak ditemukan.", 404);
  }

  try {
    const updated = await updateCircuitById(circuitId, parsed.data);
    return okJson(updated);
  } catch (error) {
    if (error instanceof Error && error.message === "CIRCUIT_NOT_FOUND") {
      return errorJson("CIRCUIT_NOT_FOUND", "Sirkuit tidak ditemukan.", 404);
    }
    throw error;
  }
}
