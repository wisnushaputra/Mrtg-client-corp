import { z } from "zod";
import { errorJson, okJson } from "@/lib/http";
import { requireCustomerSession } from "@/services/auth/session";
import { listCustomerAlerts } from "@/services/monitoring/service";

const alertStatusQuerySchema = z.enum(["ACTIVE", "RESOLVED"]);

export async function GET(request: Request) {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  let rawStatus: string | null;
  try {
    const url = new URL(request.url);
    rawStatus = url.searchParams.get("status");
  } catch {
    return errorJson("INVALID_QUERY", "Parameter query tidak valid.", 400);
  }

  let statusFilter: z.infer<typeof alertStatusQuerySchema> | undefined;
  if (rawStatus !== null) {
    const parsedStatus = alertStatusQuerySchema.safeParse(rawStatus);
    if (!parsedStatus.success) {
      return errorJson(
        "INVALID_QUERY",
        "Parameter status harus berupa ACTIVE atau RESOLVED.",
        400
      );
    }
    statusFilter = parsedStatus.data;
  }

  const alerts = await listCustomerAlerts(auth.session.customerId, {
    ...(statusFilter ? { status: statusFilter } : {}),
  });
  return okJson(alerts);
}
