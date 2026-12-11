import { errorJson, okJson } from "@/lib/http";
import { requireCustomerSession } from "@/services/auth/session";
import { listCustomerCircuits } from "@/services/customers/service";

export async function GET() {
  const auth = await requireCustomerSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  const circuits = await listCustomerCircuits(auth.session.customerId);
  return okJson(circuits);
}
