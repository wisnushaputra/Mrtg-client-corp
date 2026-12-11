import { errorJson, okJson } from "@/lib/http";
import { requireCustomerSession } from "@/services/auth/session";
import { getCustomerMonthlySla } from "@/services/sla/service";
import { mapSlaServiceError, parseSlaQuery } from "./_helpers";

export async function GET(request: Request) {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  const parsedQuery = parseSlaQuery(request);
  if (!parsedQuery.ok) {
    return parsedQuery.response;
  }

  try {
    const result = await getCustomerMonthlySla({
      customerId: auth.session.customerId,
      month: parsedQuery.data.month,
      ...(parsedQuery.data.circuitId !== undefined
        ? { circuitId: parsedQuery.data.circuitId }
        : {}),
    });
    return okJson(result);
  } catch (error) {
    const mapped = mapSlaServiceError(error);
    if (mapped) {
      return mapped;
    }
    throw error;
  }
}
