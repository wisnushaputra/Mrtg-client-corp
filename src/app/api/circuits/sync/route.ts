import { clearSessionCookie } from "@/app/api/auth/_helpers";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import {
  requireCustomerSession,
  revokeSessionById,
} from "@/services/auth/session";
import { createCactiClient } from "@/services/cacti/client";
import { syncCustomerFromCacti } from "@/services/customers/service";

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

export async function POST(request: Request) {
  if (!assertSameOrigin(request)) {
    return errorJson("FORBIDDEN", "Permintaan lintas situs ditolak.", 403);
  }

  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  const { session } = auth;
  if (!session.cactiCookie || !session.customer?.cactiUsername) {
    return expiredCactiSessionResponse(session.id);
  }

  let graphsResult;
  try {
    graphsResult = await createCactiClient().fetchAllowedGraphs(
      session.cactiCookie
    );
  } catch {
    return errorJson(
      "CACTI_UNREACHABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  if (graphsResult.status === "SESSION_EXPIRED") {
    return expiredCactiSessionResponse(session.id);
  }

  if (graphsResult.status !== "OK") {
    return errorJson(
      "CACTI_UNREACHABLE",
      "Server monitoring Cacti tidak dapat dihubungi.",
      502
    );
  }

  const { circuits } = await syncCustomerFromCacti(
    session.customer.cactiUsername,
    graphsResult.graphs
  );
  return okJson(circuits);
}
