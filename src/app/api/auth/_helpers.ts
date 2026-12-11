import { errorJson } from "@/lib/http";
import { SESSION_COOKIE_NAME } from "@/services/auth/session";
import type { NextResponse } from "next/server";

export function extractClientIp(request: Request): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwardedFor = request.headers.get("x-forwarded-for");
  if (forwardedFor) {
    const parts = forwardedFor
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const rightmostIp = parts.at(-1);
    if (rightmostIp) {
      return rightmostIp;
    }
  }

  return "unknown";
}

export async function parseJsonBody(
  request: Request
): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const data: unknown = await request.json();
    return { ok: true, data };
  } catch {
    return { ok: false };
  }
}

export function buildSessionCookieOptions(maxAgeSeconds: number) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  };
}

export function attachSessionCookie(
  response: NextResponse,
  rawToken: string,
  ttlHours: number
): void {
  response.cookies.set(
    SESSION_COOKIE_NAME,
    rawToken,
    buildSessionCookieOptions(ttlHours * 3600)
  );
}

export function clearSessionCookie(response: NextResponse): void {
  response.cookies.set(SESSION_COOKIE_NAME, "", buildSessionCookieOptions(0));
}

export function rateLimitedResponse(retryAfterSec: number) {
  const response = errorJson(
    "RATE_LIMITED",
    "Terlalu banyak percobaan login. Silakan coba lagi nanti.",
    429
  );
  response.headers.set("Retry-After", String(retryAfterSec));
  return response;
}
