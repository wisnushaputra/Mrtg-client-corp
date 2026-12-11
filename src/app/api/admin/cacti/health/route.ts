import { errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { createCactiClient } from "@/services/cacti/client";

export async function GET() {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  try {
    const health = await createCactiClient().checkHealth();
    return okJson({
      reachable: health.reachable,
      statusCode: health.statusCode,
      latencyMs: health.latencyMs,
    });
  } catch {
    return okJson({
      reachable: false,
      statusCode: null,
      latencyMs: 0,
    });
  }
}
