import { errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { listCustomersForAdmin } from "@/services/customers/service";

export async function GET(request: Request) {
  const auth = await requireAdminSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  let search: string | undefined;
  try {
    const url = new URL(request.url);
    const rawSearch =
      url.searchParams.get("search") ?? url.searchParams.get("q");
    if (rawSearch !== null) {
      const trimmed = rawSearch.trim();
      if (trimmed.length > 0) {
        search = trimmed;
      }
    }
  } catch {
    return errorJson("INVALID_QUERY", "Parameter query tidak valid.", 400);
  }

  const customers = await listCustomersForAdmin(search);
  return okJson(customers);
}
