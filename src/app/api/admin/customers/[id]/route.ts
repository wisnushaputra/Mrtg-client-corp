import { z } from "zod";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { updateCustomerProfile } from "@/services/customers/service";

const updateCustomerBodySchema = z.object({
  companyName: z.string().trim().max(160).nullable().optional(),
  picName: z.string().trim().max(120).nullable().optional(),
  picPhone: z.string().trim().max(60).nullable().optional(),
  isActive: z.boolean().optional(),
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

  const parsed = updateCustomerBodySchema.safeParse(rawBody);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "Data pelanggan tidak valid.",
      400
    );
  }

  const { id } = await context.params;
  if (!id || !id.trim()) {
    return errorJson("CUSTOMER_NOT_FOUND", "Pelanggan tidak ditemukan.", 404);
  }

  try {
    const updated = await updateCustomerProfile(id, parsed.data);
    return okJson(updated);
  } catch (error) {
    if (error instanceof Error && error.message === "CUSTOMER_NOT_FOUND") {
      return errorJson("CUSTOMER_NOT_FOUND", "Pelanggan tidak ditemukan.", 404);
    }
    throw error;
  }
}
