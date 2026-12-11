import { cookies } from "next/headers";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";
import {
  SESSION_COOKIE_NAME,
  getSessionFromToken,
  revokeSessionById,
} from "@/services/auth/session";
import { clearSessionCookie } from "../_helpers";

export async function POST(request: Request) {
  if (!assertSameOrigin(request)) {
    return errorJson("FORBIDDEN", "Permintaan lintas situs ditolak.", 403);
  }

  const cookieStore = await cookies();
  const rawToken = cookieStore.get(SESSION_COOKIE_NAME)?.value;

  if (rawToken) {
    const session = await getSessionFromToken(rawToken);
    if (session) {
      await revokeSessionById(session.id);
    }
  }

  const response = okJson({ loggedOut: true });
  clearSessionCookie(response);
  return response;
}
