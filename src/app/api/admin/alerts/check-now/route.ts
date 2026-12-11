import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import { requireAdminSession } from "@/services/auth/session";
import { runMonitoringPass } from "@/services/monitoring/service";

export async function POST(request: Request) {
  if (!assertSameOrigin(request)) {
    return errorJson("FORBIDDEN", "Permintaan lintas situs ditolak.", 403);
  }

  const auth = await requireAdminSession();
  if (!auth.ok) {
    return errorJson(auth.code, auth.message, auth.status);
  }

  try {
    const result = await runMonitoringPass();
    return okJson(result);
  } catch {
    return errorJson(
      "MONITORING_CHECK_FAILED",
      "Pemeriksaan monitoring Cacti gagal dijalankan.",
      502
    );
  }
}
