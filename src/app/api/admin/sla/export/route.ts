import { errorJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { getAdminMonthlySla } from "@/services/sla/service";
import {
  buildSlaCsvResponse,
  mapSlaServiceError,
  parseSlaQuery,
} from "../../../sla/_helpers";

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  const parsedQuery = parseSlaQuery(request, { validateCsvFormat: true });
  if (!parsedQuery.ok) {
    return parsedQuery.response;
  }

  try {
    const result = await getAdminMonthlySla({
      month: parsedQuery.data.month,
      ...(parsedQuery.data.customerId !== undefined
        ? { customerId: parsedQuery.data.customerId }
        : {}),
    });
    return buildSlaCsvResponse(result.month, result.reports);
  } catch (error) {
    const mapped = mapSlaServiceError(error);
    if (mapped) {
      return mapped;
    }
    throw error;
  }
}
