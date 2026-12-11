import { z } from "zod";
import { getEnv } from "@/lib/env";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { checkRateLimit, resetRateLimit } from "@/services/auth/rate-limit";
import { createCustomerSession } from "@/services/auth/session";
import { createCactiClient } from "@/services/cacti/client";
import { syncCustomerFromCacti } from "@/services/customers/service";
import {
  attachSessionCookie,
  extractClientIp,
  parseJsonBody,
  rateLimitedResponse,
} from "../_helpers";

const loginSchema = z.object({
  username: z.string().trim().min(1, "Username Cacti wajib diisi."),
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

  const parsed = loginSchema.safeParse(bodyResult.data);
  if (!parsed.success) {
    return errorJson(
      "VALIDATION_ERROR",
      "Username dan kata sandi wajib diisi.",
      400
    );
  }

  const { username, password } = parsed.data;
  const ip = extractClientIp(request);
  const rateLimitKey = `customer:${ip}:${username}`;
  const rate = checkRateLimit(rateLimitKey);
  if (!rate.allowed) {
    return rateLimitedResponse(rate.retryAfterSec);
  }

  const cactiClient = createCactiClient();

  let loginResult;
  try {
    loginResult = await cactiClient.login(username, password);
  } catch {
    return errorJson(
      "CACTI_UNAVAILABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  if (loginResult.status === "UPSTREAM_UNAVAILABLE") {
    return errorJson(
      "CACTI_UNAVAILABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  if (loginResult.status === "INVALID_CREDENTIALS") {
    return errorJson(
      "INVALID_CREDENTIALS",
      "Username atau kata sandi Cacti salah.",
      401
    );
  }

  let graphsResult;
  try {
    graphsResult = await cactiClient.fetchAllowedGraphs(
      loginResult.cookieHeader
    );
  } catch {
    return errorJson(
      "CACTI_UNAVAILABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  if (graphsResult.status === "UPSTREAM_UNAVAILABLE") {
    return errorJson(
      "CACTI_UNAVAILABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  if (graphsResult.status === "SESSION_EXPIRED") {
    return errorJson("INVALID_CREDENTIALS", "Sesi Cacti tidak valid.", 401);
  }

  const { customer, circuits } = await syncCustomerFromCacti(
    username,
    graphsResult.graphs
  );

  if (customer.isActive === false) {
    return errorJson(
      "ACCOUNT_INACTIVE",
      "Akun pelanggan tidak aktif. Hubungi NOC Passnet.",
      403
    );
  }

  const ttlHours = getEnv().SESSION_TTL_HOURS;
  const { rawToken } = await createCustomerSession({
    customerId: customer.id,
    cactiCookie: loginResult.cookieHeader,
    ttlHours,
  });

  resetRateLimit(rateLimitKey);

  const response = okJson({
    role: "CUSTOMER" as const,
    customer: {
      id: customer.id,
      cactiUsername: customer.cactiUsername,
      companyName: customer.companyName,
      picName: customer.picName,
      picPhone: customer.picPhone,
      isActive: customer.isActive,
    },
    circuits,
  });
  attachSessionCookie(response, rawToken, ttlHours);
  return response;
}
