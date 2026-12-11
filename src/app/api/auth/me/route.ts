import { cookies } from "next/headers";
import { errorJson, okJson } from "@/lib/http";
import { SESSION_COOKIE_NAME, getSessionFromToken } from "@/services/auth/session";

export async function GET() {
  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (!rawToken) {
    return errorJson("UNAUTHORIZED", "Silakan masuk terlebih dahulu.", 401);
  }

  const session = await getSessionFromToken(rawToken);
  if (!session) {
    return errorJson(
      "UNAUTHORIZED",
      "Sesi tidak valid atau telah kedaluwarsa.",
      401
    );
  }

  if (session.role === "CUSTOMER") {
    if (!session.customer || !session.customer.isActive) {
      return errorJson(
        "UNAUTHORIZED",
        "Sesi tidak valid atau akun tidak aktif.",
        401
      );
    }
    return okJson({
      role: "CUSTOMER" as const,
      customer: session.customer,
    });
  }

  if (!session.adminUser || !session.adminUser.isActive) {
    return errorJson(
      "UNAUTHORIZED",
      "Sesi tidak valid atau akun tidak aktif.",
      401
    );
  }

  return okJson({
    role: "ADMIN" as const,
    admin: session.adminUser,
  });
}
