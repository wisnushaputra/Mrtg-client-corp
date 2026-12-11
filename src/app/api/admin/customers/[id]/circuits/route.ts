import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { upsertManualCircuit } from "@/services/customers/service";

const createManualCircuitBodySchema = z.object({
  cactiGraphId: z.number().int().positive(),
  cactiRawTitle: z.string().trim().min(1).max(200).optional(),
  displayAlias: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  targetSlaPercent: z.number().finite().min(90).max(100).optional(),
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

  const parsed = createManualCircuitBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Data sirkuit tidak valid.",
      400
    );
  }

  const { id } = await context.params;
  if (!id || !id.trim()) {
    return errorJson("CUSTOMER_NOT_FOUND", "Pelanggan tidak ditemukan.", 404);
  }

  try {
    const circuit = await upsertManualCircuit(id, parsed.data);
    return okJson(circuit, 201);
  } catch (error) {
    if (error instanceof Error && error.message === "CUSTOMER_NOT_FOUND") {
      return errorJson("CUSTOMER_NOT_FOUND", "Pelanggan tidak ditemukan.", 404);
    }
    throw error;
  }
}
