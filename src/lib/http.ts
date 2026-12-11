import { NextResponse } from "next/server";

export interface ApiSuccessEnvelope<T> {
  ok: true;
  data: T;
}

export interface ApiErrorEnvelope {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export function okJson<T>(
  data: T,
  status = 200
): NextResponse<ApiSuccessEnvelope<T>> {
  return NextResponse.json({ ok: true, data }, { status });
}

export function errorJson(
  code: string,
  message: string,
  status: number
): NextResponse<ApiErrorEnvelope> {
  return NextResponse.json(
    {
      ok: false,
      error: {
        code,
        message,
      },
    },
    { status }
  );
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function resolveExpectedHost(request: Request): string | null {
  const forwardedHost = request.headers.get("x-forwarded-host");
  if (forwardedHost) {
    const first = forwardedHost.split(",")[0]?.trim();
    if (first) {
      return first.toLowerCase();
    }
  }

  const hostHeader = request.headers.get("host")?.trim();
  if (hostHeader) {
    return hostHeader.toLowerCase();
  }

  try {
    return new URL(request.url).host.toLowerCase();
  } catch {
    return null;
  }
}

export function assertSameOrigin(request: Request): boolean {
  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return true;
  }

  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  const expectedHost = resolveExpectedHost(request);
  if (!expectedHost) {
    return false;
  }

  const origin = request.headers.get("origin")?.trim();
  if (origin !== undefined) {
    if (!origin || origin.toLowerCase() === "null") {
      return false;
    }
    try {
      const originUrl = new URL(origin);
      return originUrl.host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get("referer")?.trim();
  if (referer !== undefined) {
    try {
      const refererUrl = new URL(referer);
      return refererUrl.host.toLowerCase() === expectedHost;
    } catch {
      return false;
    }
  }

  return true;
}
