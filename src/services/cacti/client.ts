import { z } from "zod";
import { getEnv } from "@/lib/env";
import {
  extractCsrfToken,
  isCactiLoginPageHtml,
  parseAllowedGraphsHtml,
  parseGraphXportCsv,
} from "./parser";
import type {
  CactiBinaryResult,
  CactiClient,
  CactiClientOptions,
  CactiCsvResult,
  CactiGraphsResult,
  CactiHealthResult,
  CactiLoginResult,
  FetchGraphCsvOptions,
  FetchGraphImageOptions,
  GraphRange,
} from "./types";

const RANGE_SECONDS: Record<GraphRange, number> = {
  daily: 86_400,
  weekly: 604_800,
  "30d": 2_592_000,
};

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_CSV_WINDOW_SECONDS = 3_600;
const MAX_REDIRECT_HOPS = 5;
const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);
const SESSION_EXPIRED_STATUS_CODES = new Set([301, 302, 401, 403]);
const ALLOWED_RASTER_IMAGE_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

const rraMapSchema = z.record(
  z.enum(["daily", "weekly", "30d"]),
  z.coerce.number().int().nonnegative()
);

function parseRraIdForRange(
  range: GraphRange,
  rraMapJson: string | undefined
): number | undefined {
  if (!rraMapJson || !rraMapJson.trim()) {
    return undefined;
  }

  try {
    const parsedJson = JSON.parse(rraMapJson);
    const parsedMap = rraMapSchema.safeParse(parsedJson);
    if (!parsedMap.success) {
      return undefined;
    }
    return parsedMap.data[range];
  } catch {
    return undefined;
  }
}

export function resolveRangeParams(
  range: GraphRange,
  nowSeconds?: number,
  rraMapJson?: string
): { graphStart: number; graphEnd: number; rraId?: number } {
  const seconds = RANGE_SECONDS[range];
  if (!seconds) {
    throw new Error(`Invalid graph range: ${String(range)}`);
  }

  const graphEnd =
    nowSeconds !== undefined
      ? Math.floor(nowSeconds)
      : Math.floor(Date.now() / 1000);
  const graphStart = graphEnd - seconds;
  const rraId = parseRraIdForRange(range, rraMapJson);

  return rraId !== undefined
    ? { graphStart, graphEnd, rraId }
    : { graphStart, graphEnd };
}

function normalizeBaseUrl(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("CACTI_BASE_URL must use http or https protocol");
  }
  return parsed.toString().replace(/\/+$/, "");
}

function buildCactiUrl(
  baseUrl: string,
  relativePath: string,
  query?: Record<string, string>
): URL {
  const cleanedPath = relativePath.replace(/^\/+/, "");
  if (cleanedPath.startsWith("//") || /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(cleanedPath)) {
    throw new Error("Cross-origin or absolute Cacti path is not allowed");
  }

  const base = new URL(`${baseUrl}/`);
  const target = new URL(cleanedPath, base);
  if (target.origin !== base.origin) {
    throw new Error("Cacti target URL escaped configured base origin");
  }

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      target.searchParams.set(key, value);
    }
  }

  return target;
}

function resolveSameOriginRedirect(
  baseUrl: string,
  currentUrl: string,
  location: string
): URL | null {
  try {
    const base = new URL(baseUrl);
    const resolved = new URL(location, currentUrl);
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
      return null;
    }
    if (resolved.origin !== base.origin) {
      return null;
    }
    return resolved;
  } catch {
    return null;
  }
}

function splitCombinedSetCookie(raw: string): string[] {
  return raw
    .split(/,(?=\s*[^;,=\s]+=)/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function extractSetCookieHeaders(headers: Headers): string[] {
  const maybeGetSetCookie = (
    headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie;

  if (typeof maybeGetSetCookie === "function") {
    return maybeGetSetCookie.call(headers).flatMap(splitCombinedSetCookie);
  }

  const raw = headers.get("set-cookie");
  if (!raw) {
    return [];
  }

  return splitCombinedSetCookie(raw);
}

function mergeSetCookiesIntoJar(
  jar: Map<string, string>,
  setCookieHeaders: string[]
): void {
  for (const header of setCookieHeaders) {
    const firstPair = header.split(";")[0]?.trim();
    if (!firstPair) {
      continue;
    }

    const eqIndex = firstPair.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const name = firstPair.slice(0, eqIndex).trim();
    const value = firstPair.slice(eqIndex + 1).trim();
    if (!name) {
      continue;
    }

    if (!value || value.toLowerCase() === "deleted") {
      jar.delete(name);
    } else {
      jar.set(name, value);
    }
  }
}

function serializeCookieJar(jar: Map<string, string>): string {
  return Array.from(jar.entries())
    .map(([name, value]) => `${name}=${value}`)
    .join("; ");
}

function assertPositiveGraphId(cactiGraphId: number): void {
  if (!Number.isInteger(cactiGraphId) || cactiGraphId <= 0) {
    throw new Error("cactiGraphId must be a positive integer");
  }
}

export function createCactiClient(options: CactiClientOptions = {}): CactiClient {
  const fetchFn = options.fetchFn ?? fetch;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  const resolveConfig = (): { baseUrl: string; rraMapJson?: string } => {
    if (options.baseUrl !== undefined) {
      return {
        baseUrl: normalizeBaseUrl(options.baseUrl),
        rraMapJson: options.rraMapJson,
      };
    }

    const env = getEnv();
    return {
      baseUrl: normalizeBaseUrl(env.CACTI_BASE_URL),
      rraMapJson: options.rraMapJson ?? env.CACTI_RRA_MAP,
    };
  };

  const fetchWithTimeout = async (
    url: string,
    init: RequestInit
  ): Promise<Response> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetchFn(url, {
        ...init,
        redirect: "manual",
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
  };

  const followSameOriginRedirects = async (
    baseUrl: string,
    initialUrl: string,
    initialResponse: Response,
    jar: Map<string, string>
  ): Promise<
    | { ok: true; response: Response; finalUrl: string }
    | { ok: false; message: string; statusCode?: number }
  > => {
    let response = initialResponse;
    let currentUrl = initialUrl;

    for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
      if (!REDIRECT_STATUS_CODES.has(response.status)) {
        return { ok: true, response, finalUrl: currentUrl };
      }

      const location = response.headers.get("location");
      if (!location) {
        return { ok: true, response, finalUrl: currentUrl };
      }

      const nextUrl = resolveSameOriginRedirect(baseUrl, currentUrl, location);
      if (!nextUrl) {
        return {
          ok: false,
          message: "Rejected cross-origin redirect from Cacti server",
          statusCode: response.status,
        };
      }

      currentUrl = nextUrl.toString();
      const headers: Record<string, string> = {};
      const cookieHeader = serializeCookieJar(jar);
      if (cookieHeader) {
        headers.Cookie = cookieHeader;
      }

      response = await fetchWithTimeout(currentUrl, {
        method: "GET",
        headers,
      });
      mergeSetCookiesIntoJar(jar, extractSetCookieHeaders(response.headers));
    }

    return {
      ok: false,
      message: "Exceeded maximum Cacti redirect hops",
    };
  };

  return {
    async login(username: string, password: string): Promise<CactiLoginResult> {
      if (!username.trim() || !password) {
        return {
          status: "INVALID_CREDENTIALS",
          message: "Cacti username and password are required",
        };
      }

      const { baseUrl } = resolveConfig();
      const jar = new Map<string, string>();

      try {
        const loginUrl = buildCactiUrl(baseUrl, "index.php").toString();
        const initialGet = await fetchWithTimeout(loginUrl, {
          method: "GET",
        });
        mergeSetCookiesIntoJar(jar, extractSetCookieHeaders(initialGet.headers));

        const getResult = await followSameOriginRedirects(
          baseUrl,
          loginUrl,
          initialGet,
          jar
        );
        if (!getResult.ok) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: getResult.message,
            statusCode: getResult.statusCode,
          };
        }

        if (!getResult.response.ok) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: `Cacti login page returned HTTP ${getResult.response.status}`,
            statusCode: getResult.response.status,
          };
        }

        const loginHtml = await getResult.response.text();
        const csrfToken = extractCsrfToken(loginHtml);

        const bodyParams = new URLSearchParams({
          action: "login",
          login_username: username,
          login_password: password,
        });
        if (csrfToken) {
          bodyParams.set("__csrf_magic", csrfToken);
        }

        const postHeaders: Record<string, string> = {
          "Content-Type": "application/x-www-form-urlencoded",
        };
        const preAuthCookie = serializeCookieJar(jar);
        if (preAuthCookie) {
          postHeaders.Cookie = preAuthCookie;
        }

        const postResponse = await fetchWithTimeout(getResult.finalUrl, {
          method: "POST",
          headers: postHeaders,
          body: bodyParams.toString(),
        });
        mergeSetCookiesIntoJar(jar, extractSetCookieHeaders(postResponse.headers));

        const postResult = await followSameOriginRedirects(
          baseUrl,
          getResult.finalUrl,
          postResponse,
          jar
        );
        if (!postResult.ok) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: postResult.message,
            statusCode: postResult.statusCode,
          };
        }

        const finalResponse = postResult.response;
        if (finalResponse.status === 401 || finalResponse.status === 403) {
          return {
            status: "INVALID_CREDENTIALS",
            message: "Invalid Cacti username or password",
          };
        }

        if (!finalResponse.ok) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: `Cacti login returned HTTP ${finalResponse.status}`,
            statusCode: finalResponse.status,
          };
        }

        const finalHtml = await finalResponse.text();
        if (isCactiLoginPageHtml(finalHtml)) {
          return {
            status: "INVALID_CREDENTIALS",
            message: "Invalid Cacti username or password",
          };
        }

        const cookieHeader = serializeCookieJar(jar);
        if (!cookieHeader) {
          return {
            status: "INVALID_CREDENTIALS",
            message: "Cacti did not return a session cookie",
          };
        }

        return {
          status: "OK",
          cookieHeader,
        };
      } catch (err) {
        return {
          status: "UPSTREAM_UNAVAILABLE",
          message:
            err instanceof Error
              ? err.message
              : "Failed to connect to Cacti server",
        };
      }
    },

    async fetchAllowedGraphs(cookieHeader: string): Promise<CactiGraphsResult> {
      const { baseUrl } = resolveConfig();

      try {
        const graphsUrl = buildCactiUrl(baseUrl, "graph_view.php").toString();
        const response = await fetchWithTimeout(graphsUrl, {
          method: "GET",
          headers: {
            Cookie: cookieHeader,
          },
        });

        if (SESSION_EXPIRED_STATUS_CODES.has(response.status)) {
          return { status: "SESSION_EXPIRED" };
        }

        if (!response.ok) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: `Cacti graph_view.php returned HTTP ${response.status}`,
            statusCode: response.status,
          };
        }

        const html = await response.text();
        if (isCactiLoginPageHtml(html)) {
          return { status: "SESSION_EXPIRED" };
        }

        return {
          status: "OK",
          graphs: parseAllowedGraphsHtml(html),
        };
      } catch (err) {
        return {
          status: "UPSTREAM_UNAVAILABLE",
          message:
            err instanceof Error
              ? err.message
              : "Failed to fetch Cacti allowed graphs",
        };
      }
    },

    async fetchGraphImage(
      cookieHeader: string,
      cactiGraphId: number,
      range: GraphRange,
      imgOptions: FetchGraphImageOptions = {}
    ): Promise<CactiBinaryResult> {
      assertPositiveGraphId(cactiGraphId);
      const { baseUrl, rraMapJson } = resolveConfig();

      const rangeParams = resolveRangeParams(
        range,
        imgOptions.nowSeconds,
        imgOptions.rraMapJson ?? rraMapJson
      );

      const query: Record<string, string> = {
        local_graph_id: String(cactiGraphId),
        graph_start: String(rangeParams.graphStart),
        graph_end: String(rangeParams.graphEnd),
      };
      if (rangeParams.rraId !== undefined) {
        query.rra_id = String(rangeParams.rraId);
      }
      if (imgOptions.graphWidth !== undefined) {
        query.graph_width = String(imgOptions.graphWidth);
      }
      if (imgOptions.graphHeight !== undefined) {
        query.graph_height = String(imgOptions.graphHeight);
      }

      try {
        const imageUrl = buildCactiUrl(
          baseUrl,
          "graph_image.php",
          query
        ).toString();
        const response = await fetchWithTimeout(imageUrl, {
          method: "GET",
          headers: {
            Cookie: cookieHeader,
          },
        });

        if (SESSION_EXPIRED_STATUS_CODES.has(response.status)) {
          return { status: "SESSION_EXPIRED" };
        }

        if (!response.ok) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: `Cacti graph_image.php returned HTTP ${response.status}`,
            statusCode: response.status,
          };
        }

        const rawContentType = response.headers.get("content-type") ?? "";
        const contentType = rawContentType.split(";")[0]?.trim().toLowerCase() ?? "";
        if (!contentType.startsWith("image/")) {
          return { status: "SESSION_EXPIRED" };
        }
        if (!ALLOWED_RASTER_IMAGE_TYPES.has(contentType)) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: `Unsupported Cacti graph image content type: ${contentType}`,
          };
        }

        const data = new Uint8Array(await response.arrayBuffer());
        if (data.byteLength === 0) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: "Cacti graph_image.php returned an empty image payload",
          };
        }

        return {
          status: "OK",
          contentType,
          data,
        };
      } catch (err) {
        return {
          status: "UPSTREAM_UNAVAILABLE",
          message:
            err instanceof Error
              ? err.message
              : "Failed to fetch Cacti graph image",
        };
      }
    },

    async fetchGraphCsv(
      cookieHeader: string,
      cactiGraphId: number,
      windowSeconds = DEFAULT_CSV_WINDOW_SECONDS,
      csvOptions: FetchGraphCsvOptions = {}
    ): Promise<CactiCsvResult> {
      assertPositiveGraphId(cactiGraphId);
      if (!Number.isFinite(windowSeconds) || windowSeconds <= 0) {
        throw new Error("windowSeconds must be a positive number");
      }

      const { baseUrl } = resolveConfig();
      const graphEnd =
        csvOptions.nowSeconds !== undefined
          ? Math.floor(csvOptions.nowSeconds)
          : Math.floor(Date.now() / 1000);
      const graphStart = graphEnd - Math.floor(windowSeconds);

      const query: Record<string, string> = {
        local_graph_id: String(cactiGraphId),
        graph_start: String(graphStart),
        graph_end: String(graphEnd),
      };
      if (csvOptions.rraId !== undefined) {
        query.rra_id = String(csvOptions.rraId);
      }

      try {
        const csvUrl = buildCactiUrl(
          baseUrl,
          "graph_xport.php",
          query
        ).toString();
        const response = await fetchWithTimeout(csvUrl, {
          method: "GET",
          headers: {
            Cookie: cookieHeader,
          },
        });

        if (SESSION_EXPIRED_STATUS_CODES.has(response.status)) {
          return { status: "SESSION_EXPIRED" };
        }

        if (!response.ok) {
          return {
            status: "UPSTREAM_UNAVAILABLE",
            message: `Cacti graph_xport.php returned HTTP ${response.status}`,
            statusCode: response.status,
          };
        }

        const contentType = (
          response.headers.get("content-type") ?? ""
        ).toLowerCase();
        const text = await response.text();

        if (
          contentType.includes("text/html") ||
          isCactiLoginPageHtml(text) ||
          /^\s*(?:<!doctype\s+html|<html)\b/i.test(text)
        ) {
          return { status: "SESSION_EXPIRED" };
        }

        return {
          status: "OK",
          csv: text,
          samples: parseGraphXportCsv(text),
        };
      } catch (err) {
        return {
          status: "UPSTREAM_UNAVAILABLE",
          message:
            err instanceof Error
              ? err.message
              : "Failed to fetch Cacti graph CSV",
        };
      }
    },

    async checkHealth(): Promise<CactiHealthResult> {
      const { baseUrl } = resolveConfig();
      const startedAt = Date.now();

      try {
        const healthUrl = buildCactiUrl(baseUrl, "index.php").toString();
        const response = await fetchWithTimeout(healthUrl, {
          method: "GET",
        });

        if (REDIRECT_STATUS_CODES.has(response.status)) {
          const location = response.headers.get("location");
          if (location && !resolveSameOriginRedirect(baseUrl, healthUrl, location)) {
            return {
              reachable: false,
              statusCode: response.status,
              latencyMs: Date.now() - startedAt,
              baseUrl,
              error: "Rejected cross-origin redirect from Cacti server",
            };
          }
        }

        await response.body?.cancel?.();

        const reachable = response.status < 500;
        return {
          reachable,
          statusCode: response.status,
          latencyMs: Date.now() - startedAt,
          baseUrl,
          ...(reachable ? {} : { error: `HTTP ${response.status}` }),
        };
      } catch (err) {
        return {
          reachable: false,
          statusCode: null,
          latencyMs: Date.now() - startedAt,
          baseUrl,
          error:
            err instanceof Error
              ? err.message
              : "Failed to connect to Cacti server",
        };
      }
    },
  };
}
