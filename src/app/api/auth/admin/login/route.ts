import { z } from "zod";
import { getEnv } from "@/lib/env";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { prisma } from "@/lib/prisma";
import { verifyPassword } from "@/services/auth/password";
import { checkRateLimit, resetRateLimit } from "@/services/auth/rate-limit";
import { createAdminSession } from "@/services/auth/session";
import {
  attachSessionCookie,
  extractClientIp,
  parseJsonBody,
  rateLimitedResponse,
} from "../../_helpers";

const adminLoginSchema = z.object({
  email: z.string().trim().email("Format email tidak valid."),
  password: z.string().min(1, "Kata sandi wajib diisi."),
});

export async function POST(request: Request) {
  if (!assertSameOrigin(request)) {
    return errorJson("FORBIDDEN", "Permintaan lintas situs ditolak.", 403);
  }

  const bodyResult = await parseJsonBody(request);
  if (!bodyResult.ok) {
    return errorJson("VALIDATION_ERROR", "Format JSON tidak valid.", 400);
  }

  const parsed = adminLoginSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      "Email dan kata sandi wajib diisi dengan format yang benar.",
      400
    );
  }

  const email = parsed.data.email.toLowerCase();
  const password = parsed.data.password;
  const ip = extractClientIp(request);
  const rateLimitKey = `admin:${ip}:${email}`;
  const rate = checkRateLimit(rateLimitKey);
  if (!rate.allowed) {
    return rateLimitedResponse(rate.retryAfterSec);
  }

  const admin = await prisma.adminUser.findUnique({
    where: { email },
  });

  if (!admin || !admin.isActive) {
    return errorJson(
      "INVALID_CREDENTIALS",
      "Email atau kata sandi Admin NOC salah.",
      401
    );
  }

  const passwordValid = await verifyPassword(password, admin.passwordHash);
  if (!passwordValid) {
    return errorJson(
      "INVALID_CREDENTIALS",
      "Email atau kata sandi Admin NOC salah.",
      401
    );
  }

  const ttlHours = getEnv().SESSION_TTL_HOURS;
  const { rawToken } = await createAdminSession({
    adminUserId: admin.id,
    ttlHours,
  });

  resetRateLimit(rateLimitKey);

  const response = okJson({
    role: "ADMIN" as const,
    admin: {
      id: admin.id,
      email: admin.email,
      name: admin.name,
      isActive: admin.isActive,
    },
  });
  attachSessionCookie(response, rawToken, ttlHours);
  return response;
}
