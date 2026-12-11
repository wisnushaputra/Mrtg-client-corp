import { NextResponse } from "next/server";
import { z } from "zod";
import { clearSessionCookie } from "@/app/api/auth/_helpers";
import { errorJson } from "@/lib/http";
import {
  requireCustomerSession,
  revokeSessionById,
} from "@/services/auth/session";
import { createCactiClient } from "@/services/cacti/client";
import { assertCustomerOwnsCircuit } from "@/services/customers/service";

const rangeSchema = z.enum(["daily", "weekly", "30d"]);
const ALLOWED_RASTER_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

function normalizeRasterImageType(rawContentType: string): string | null {
  const normalized = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_RASTER_IMAGE_TYPES.has(normalized) ? normalized : null;
}

async function expiredCactiSessionResponse(sessionId: string) {
  await revokeSessionById(sessionId);
  const response = errorJson(
    "CACTI_SESSION_EXPIRED",
    "Sesi Cacti telah kedaluwarsa. Silakan masuk kembali.",
    401
  );
  clearSessionCookie(response);
  return response;
}

export async function GET(
  request: Request,
  context: { params: Promise<{ circuitId: string }> }
) {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  let parsedRange;
  try {
    const url = new URL(request.url);
    parsedRange = rangeSchema.safeParse(url.searchParams.get("range"));
  } catch {
    parsedRange = { success: false as const };
  }

  if (!parsedRange.success) {
    return errorJson(
      "INVALID_RANGE",
      "Parameter range harus berupa daily, weekly, atau 30d.",
      400
    );
  }

  const { circuitId } = await context.params;
  const { session } = auth;

  let circuit;
  try {
    circuit = await assertCustomerOwnsCircuit(session.customerId, circuitId);
  } catch (error) {
    if (error instanceof Error && error.message === "CIRCUIT_NOT_FOUND") {
      return errorJson("CIRCUIT_NOT_FOUND", "Sirkuit tidak ditemukan.", 404);
    }
    throw error;
  }

  if (!circuit) {
    return errorJson("CIRCUIT_NOT_FOUND", "Sirkuit tidak ditemukan.", 404);
  }

  if (!session.cactiCookie) {
    return expiredCactiSessionResponse(session.id);
  }

  let imageResult;
  try {
    imageResult = await createCactiClient().fetchGraphImage(
      session.cactiCookie,
      circuit.cactiGraphId,
      parsedRange.data
    );
  } catch {
    return errorJson(
      "CACTI_UNREACHABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  if (imageResult.status === "SESSION_EXPIRED") {
    return expiredCactiSessionResponse(session.id);
  }

  if (imageResult.status !== "OK") {
    return errorJson(
      "CACTI_UNREACHABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  const normalizedContentType = normalizeRasterImageType(
    imageResult.contentType
  );
  if (!normalizedContentType || imageResult.data.byteLength === 0) {
    return errorJson(
      "CACTI_UNREACHABLE",
      "Server monitoring Cacti mengembalikan format gambar tidak valid.",
      502
    );
  }

  const bytes = Buffer.from(imageResult.data);
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      "Content-Type": normalizedContentType,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
