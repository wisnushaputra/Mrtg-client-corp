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

interface ExpectedOrigin {
  protocol: string;
  host: string;
}

function resolveExpectedOrigin(request: Request): ExpectedOrigin | null {
  let parsedRequestUrl: URL;
  try {
    parsedRequestUrl = new URL(request.url);
  } catch {
    return null;
  }

  // Behind Nginx/Docker, Host carries the canonical public host (e.g. mrtg.passnet.id
  // or localhost:3000). Ignore client-spoofable X-Forwarded-Host overrides.
  const hostHeader = request.headers.get("host")?.trim();
  const host = (hostHeader || parsedRequestUrl.host).toLowerCase();
  if (!host) {
    return null;
  }

  const forwardedProto = request.headers.get("x-forwarded-proto");
  let protocol = parsedRequestUrl.protocol.toLowerCase();
  if (forwardedProto !== null) {
    const firstProto = forwardedProto.split(",")[0]?.trim().toLowerCase();
    if (firstProto !== "http" && firstProto !== "https") {
      return null;
    }
    protocol = `${firstProto}:`;
  }

  return { protocol, host };
}

function matchesExpectedOrigin(rawUrl: string, expected: ExpectedOrigin): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol.toLowerCase() === expected.protocol &&
      parsed.host.toLowerCase() === expected.host
    );
  } catch {
    return false;
  }
}

export function assertSameOrigin(request: Request): boolean {
  const secFetchSite = request.headers.get("sec-fetch-site")?.trim().toLowerCase();
  if (secFetchSite === "cross-site") {
    return false;
  }

  if (SAFE_METHODS.has(request.method.toUpperCase())) {
    return true;
  }

  const expected = resolveExpectedOrigin(request);
  if (!expected) {
    return false;
  }

  const rawOrigin = request.headers.get("origin");
  if (rawOrigin !== null) {
    const origin = rawOrigin.trim();
    if (!origin || origin.toLowerCase() === "null") {
      return false;
    }
    return matchesExpectedOrigin(origin, expected);
  }

  const rawReferer = request.headers.get("referer");
  if (rawReferer !== null) {
    return matchesExpectedOrigin(rawReferer.trim(), expected);
  }

  // Fail closed on mutating requests missing Origin and Referer unless
  // Sec-Fetch-Site explicitly signals same-origin or direct navigation.
  return secFetchSite === "same-origin" || secFetchSite === "none";
}
