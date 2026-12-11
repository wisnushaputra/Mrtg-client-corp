import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  extractCsrfToken,
  isCactiLoginPageHtml,
  parseAllowedGraphsHtml,
  parseGraphXportCsv,
} from "@/services/cacti/parser";
import {
  createCactiClient,
  resolveRangeParams,
} from "@/services/cacti/client";

const FIXTURES_DIR = path.resolve(process.cwd(), "tests/fixtures");
const loginHtml = readFileSync(
  path.join(FIXTURES_DIR, "cacti-1.2.30-login.html"),
  "utf8"
);
const graphsHtml = readFileSync(
  path.join(FIXTURES_DIR, "cacti-1.2.30-graphs.html"),
  "utf8"
);
const xportCsv = readFileSync(
  path.join(FIXTURES_DIR, "cacti-1.2.30-xport.csv"),
  "utf8"
);

function makeHeadersWithSetCookie(
  cookies: string[],
  extra: Record<string, string> = {}
): Headers {
  const headers = new Headers(extra);
  for (const cookie of cookies) {
    headers.append("set-cookie", cookie);
  }
  return headers;
}

function makeResponseWithoutGetSetCookie(
  body: string,
  status: number,
  combinedSetCookie: string,
  contentType = "text/html; charset=UTF-8"
): Response {
  const fallbackHeaders = {
    get(name: string) {
      const key = name.toLowerCase();
      if (key === "set-cookie") return combinedSetCookie;
      if (key === "content-type") return contentType;
      return null;
    },
  } as unknown as Headers;

  return {
    ok: status >= 200 && status < 300,
    status,
    headers: fallbackHeaders,
    text: async () => body,
  } as unknown as Response;
}

describe("Cacti 1.2.30 parser", () => {
  it("extracts __csrf_magic from hidden input and inline script", () => {
    expect(extractCsrfToken(loginHtml)).toBe(
      "sid:cacti1234567890abcdef,1765425000"
    );

    const scriptOnlyHtml = `
      <html><head><script>var csrfMagicToken = 'sid:scriptonly999,1765425111';</script></head><body></body></html>
    `;
    expect(extractCsrfToken(scriptOnlyHtml)).toBe(
      "sid:scriptonly999,1765425111"
    );

    expect(extractCsrfToken("<html><body>No token</body></html>")).toBeNull();
  });

  it("detects Cacti login HTML accurately", () => {
    expect(isCactiLoginPageHtml(loginHtml)).toBe(true);
    expect(isCactiLoginPageHtml(graphsHtml)).toBe(false);
  });

  it("deduplicates local_graph_id from graph_view.php and trims titles", () => {
    const graphs = parseAllowedGraphsHtml(graphsHtml);
    expect(graphs).toEqual([
      {
        cactiGraphId: 101,
        cactiRawTitle: "PT Nusantara Jaya - Metro-E 100Mbps",
      },
      {
        cactiGraphId: 102,
        cactiRawTitle: "PT Bandung Barat - Dedicated 50Mbps",
      },
      {
        cactiGraphId: 103,
        cactiRawTitle: "Core-BDO - Peering IX",
      },
    ]);
  });

  it("parses graph_xport.php CSV preserving 0 and converting NaN/empty to null", () => {
    const samples = parseGraphXportCsv(xportCsv);
    expect(samples).toHaveLength(4);
    expect(samples[0]).toEqual({
      timestamp: new Date("2026-12-11T03:50:00Z"),
      inboundBps: 15420000.5,
      outboundBps: 6210000,
    });
    expect(samples[1]).toEqual({
      timestamp: new Date("2026-12-11T03:55:00Z"),
      inboundBps: 0,
      outboundBps: 0,
    });
    expect(samples[2]).toEqual({
      timestamp: new Date("2026-12-11T04:00:00Z"),
      inboundBps: null,
      outboundBps: null,
    });
    expect(samples[3]).toEqual({
      timestamp: new Date("2026-12-11T04:05:00Z"),
      inboundBps: null,
      outboundBps: 0,
    });
  });

  it("parses CSV when ISO date rows appear after metadata without a Date header", () => {
    const headerlessCsv = [
      '"Title:","Sample"',
      '"Step:","300"',
      '"2026-12-11 04:00:00","1000","2000"',
      '"2026-12-11 04:05:00","NaN","0"',
    ].join("\n");

    expect(parseGraphXportCsv(headerlessCsv)).toEqual([
      {
        timestamp: new Date("2026-12-11T04:00:00Z"),
        inboundBps: 1000,
        outboundBps: 2000,
      },
      {
        timestamp: new Date("2026-12-11T04:05:00Z"),
        inboundBps: null,
        outboundBps: 0,
      },
    ]);
  });
});

describe("resolveRangeParams", () => {
  it("maps daily, weekly, and 30d windows and optional CACTI_RRA_MAP", () => {
    const nowSec = 1765425600;
    expect(resolveRangeParams("daily", nowSec)).toEqual({
      graphStart: nowSec - 86_400,
      graphEnd: nowSec,
    });
    expect(resolveRangeParams("weekly", nowSec)).toEqual({
      graphStart: nowSec - 604_800,
      graphEnd: nowSec,
    });
    expect(
      resolveRangeParams("30d", nowSec, '{"daily":1,"weekly":2,"30d":4}')
    ).toEqual({
      graphStart: nowSec - 2_592_000,
      graphEnd: nowSec,
      rraId: 4,
    });
  });
});

describe("Cacti 1.2.30 HTTP client", () => {
  it("logs in by extracting CSRF token, merging multi Set-Cookie headers across redirect, and returning cookieHeader", async () => {
    const fetchMock = vi
      .fn()
      // Step 1: GET /cacti/index.php
      .mockResolvedValueOnce(
        new Response(loginHtml, {
          status: 200,
          headers: makeHeadersWithSetCookie(
            [
              "Cacti=initial_sess; path=/; HttpOnly",
              "cacti_lang=en; path=/",
            ],
            { "content-type": "text/html; charset=UTF-8" }
          ),
        })
      )
      // Step 2: POST /cacti/index.php -> 302 to graph_view.php with rotated session cookie
      .mockResolvedValueOnce(
        new Response("", {
          status: 302,
          headers: makeHeadersWithSetCookie(
            [
              "Cacti=authed_sess_123; path=/; HttpOnly",
              "cacti_rem=token_xyz; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/",
            ],
            { location: "/cacti/graph_view.php" }
          ),
        })
      )
      // Step 3: GET /cacti/graph_view.php -> 200 non-login page + fallback comma-joined Set-Cookie without getSetCookie()
      .mockResolvedValueOnce(
        makeResponseWithoutGetSetCookie(
          graphsHtml,
          200,
          "cacti_view=preview; Expires=Wed, 21 Oct 2026 07:28:00 GMT; Path=/, cacti_lang=id; Path=/"
        )
      );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const result = await client.login("cust_nusantara", "secret-pass");
    expect(result.status).toBe("OK");
    if (result.status === "OK") {
      expect(result.cookieHeader).toContain("Cacti=authed_sess_123");
      expect(result.cookieHeader).not.toContain("initial_sess");
      expect(result.cookieHeader).toContain("cacti_rem=token_xyz");
      expect(result.cookieHeader).toContain("cacti_view=preview");
      expect(result.cookieHeader).toContain("cacti_lang=id");
    }

    const postCall = fetchMock.mock.calls[1];
    expect(postCall[0]).toBe("http://10.10.10.20/cacti/index.php");
    const postInit = postCall[1] as RequestInit;
    expect(postInit.redirect).toBe("manual");
    expect((postInit.headers as Record<string, string>).Cookie).toContain(
      "Cacti=initial_sess"
    );
    const sentBody = new URLSearchParams(String(postInit.body));
    expect(sentBody.get("__csrf_magic")).toBe(
      "sid:cacti1234567890abcdef,1765425000"
    );
    expect(sentBody.get("login_username")).toBe("cust_nusantara");
    expect(sentBody.get("login_password")).toBe("secret-pass");
    expect(sentBody.get("action")).toBe("login");
  });

  it("returns INVALID_CREDENTIALS when Cacti re-renders the login form", async () => {
    const failedLoginHtml = loginHtml.replace(
      "</form>",
      '<div class="loginErrors">Invalid User Name/Password Please Retype</div></form>'
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(loginHtml, {
          status: 200,
          headers: makeHeadersWithSetCookie(["Cacti=pre; path=/"]),
        })
      )
      .mockResolvedValueOnce(
        new Response(failedLoginHtml, {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const result = await client.login("wrong", "bad");
    expect(result).toEqual({
      status: "INVALID_CREDENTIALS",
      message: "Invalid Cacti username or password",
    });
  });

  it("rejects cross-origin redirects on login to prevent SSRF", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(loginHtml, { status: 200 }))
      .mockResolvedValueOnce(
        new Response("", {
          status: 302,
          headers: { location: "https://evil.example.com/steal" },
        })
      );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const result = await client.login("cust", "pass");
    expect(result.status).toBe("UPSTREAM_UNAVAILABLE");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("fetches allowed graphs and returns SESSION_EXPIRED on expired session", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(graphsHtml, {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      )
      .mockResolvedValueOnce(
        new Response(loginHtml, {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const okRes = await client.fetchAllowedGraphs("Cacti=authed");
    expect(okRes.status).toBe("OK");
    if (okRes.status === "OK") {
      expect(okRes.graphs).toHaveLength(3);
    }

    const expiredHtmlRes = await client.fetchAllowedGraphs("Cacti=expired");
    expect(expiredHtmlRes).toEqual({ status: "SESSION_EXPIRED" });
  });

  it("returns SESSION_EXPIRED on 302 redirect in fetchAllowedGraphs and UPSTREAM_UNAVAILABLE on 500 in fetchGraphImage", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("", {
          status: 302,
          headers: { location: "index.php" },
        })
      )
      .mockResolvedValueOnce(new Response("Internal Error", { status: 500 }));

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti/",
      fetchFn: fetchMock,
    });

    expect(await client.fetchAllowedGraphs("Cacti=exp")).toEqual({
      status: "SESSION_EXPIRED",
    });

    const imgErr = await client.fetchGraphImage("Cacti=authed", 101, "daily");
    expect(imgErr.status).toBe("UPSTREAM_UNAVAILABLE");
    if (imgErr.status === "UPSTREAM_UNAVAILABLE") {
      expect(imgErr.statusCode).toBe(500);
    }
  });

  it("streams PNG on valid image/png and returns SESSION_EXPIRED on 301/302/401/403 or HTML login response", async () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(pngBytes, {
          status: 200,
          headers: { "content-type": "image/png" },
        })
      )
      .mockResolvedValueOnce(
        new Response(loginHtml, {
          status: 200,
          headers: { "content-type": "text/html; charset=UTF-8" },
        })
      )
      .mockResolvedValueOnce(
        new Response("", {
          status: 302,
          headers: { location: "index.php" },
        })
      )
      .mockResolvedValueOnce(new Response("", { status: 403 }))
      .mockResolvedValueOnce(new Response("", { status: 401 }));

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      rraMapJson: '{"daily":1,"weekly":2,"30d":3}',
      fetchFn: fetchMock,
    });

    const imgOk = await client.fetchGraphImage("Cacti=authed", 101, "weekly", {
      nowSeconds: 1765425600,
    });
    expect(imgOk.status).toBe("OK");
    if (imgOk.status === "OK") {
      expect(imgOk.contentType).toBe("image/png");
      expect(Array.from(imgOk.data)).toEqual(Array.from(pngBytes));
    }

    const requestedUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(requestedUrl.pathname).toBe("/cacti/graph_image.php");
    expect(requestedUrl.searchParams.get("local_graph_id")).toBe("101");
    expect(requestedUrl.searchParams.get("graph_start")).toBe(
      String(1765425600 - 604_800)
    );
    expect(requestedUrl.searchParams.get("graph_end")).toBe("1765425600");
    expect(requestedUrl.searchParams.get("rra_id")).toBe("2");

    expect(await client.fetchGraphImage("Cacti=exp", 101, "daily")).toEqual({
      status: "SESSION_EXPIRED",
    });
    expect(await client.fetchGraphImage("Cacti=exp", 101, "daily")).toEqual({
      status: "SESSION_EXPIRED",
    });
    expect(await client.fetchGraphImage("Cacti=exp", 101, "daily")).toEqual({
      status: "SESSION_EXPIRED",
    });
    expect(await client.fetchGraphImage("Cacti=exp", 101, "daily")).toEqual({
      status: "SESSION_EXPIRED",
    });
  });

  it("rejects image/svg+xml graph responses as UPSTREAM_UNAVAILABLE", async () => {
    const svgPayload = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(svgPayload, {
          status: 200,
          headers: { "content-type": "image/svg+xml" },
        })
      )
      .mockResolvedValueOnce(
        new Response(svgPayload, {
          status: 200,
          headers: { "content-type": "image/svg+xml; charset=utf-8" },
        })
      );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const svgRes = await client.fetchGraphImage("Cacti=authed", 101, "daily");
    expect(svgRes.status).toBe("UPSTREAM_UNAVAILABLE");

    const svgCharsetRes = await client.fetchGraphImage("Cacti=authed", 101, "daily");
    expect(svgCharsetRes.status).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("rejects empty 0-byte image payloads as UPSTREAM_UNAVAILABLE", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(new Uint8Array(0), {
        status: 200,
        headers: { "content-type": "image/png" },
      })
    );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const emptyRes = await client.fetchGraphImage("Cacti=authed", 101, "daily");
    expect(emptyRes.status).toBe("UPSTREAM_UNAVAILABLE");
  });

  it("normalizes raster content-type parameters, accepts jpeg/gif/webp, and keeps application/json as SESSION_EXPIRED", async () => {
    const sampleBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(sampleBytes, {
          status: 200,
          headers: { "content-type": "IMAGE/PNG; charset=binary" },
        })
      )
      .mockResolvedValueOnce(
        new Response(sampleBytes, {
          status: 200,
          headers: { "content-type": "image/jpeg" },
        })
      )
      .mockResolvedValueOnce(
        new Response(sampleBytes, {
          status: 200,
          headers: { "content-type": "image/gif" },
        })
      )
      .mockResolvedValueOnce(
        new Response(sampleBytes, {
          status: 200,
          headers: { "content-type": "image/webp" },
        })
      )
      .mockResolvedValueOnce(
        new Response('{"error":"session expired"}', {
          status: 200,
          headers: { "content-type": "application/json; charset=utf-8" },
        })
      );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const pngParamRes = await client.fetchGraphImage("Cacti=authed", 101, "daily");
    expect(pngParamRes).toEqual({
      status: "OK",
      contentType: "image/png",
      data: sampleBytes,
    });

    for (const expectedType of ["image/jpeg", "image/gif", "image/webp"]) {
      const res = await client.fetchGraphImage("Cacti=authed", 101, "daily");
      expect(res.status).toBe("OK");
      if (res.status === "OK") {
        expect(res.contentType).toBe(expectedType);
      }
    }

    expect(await client.fetchGraphImage("Cacti=exp", 101, "daily")).toEqual({
      status: "SESSION_EXPIRED",
    });
  });

  it("fetches and parses graph_xport.php CSV and treats HTML login or redirects as SESSION_EXPIRED", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(xportCsv, {
          status: 200,
          headers: { "content-type": "application/csv" },
        })
      )
      .mockResolvedValueOnce(
        new Response(loginHtml, {
          status: 200,
          headers: { "content-type": "text/html" },
        })
      )
      .mockResolvedValueOnce(
        new Response("", {
          status: 302,
          headers: { location: "index.php" },
        })
      );

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const csvOk = await client.fetchGraphCsv("Cacti=authed", 101, 1800, {
      nowSeconds: 1765425600,
    });
    expect(csvOk.status).toBe("OK");
    if (csvOk.status === "OK") {
      expect(csvOk.samples).toHaveLength(4);
      expect(csvOk.samples[1].inboundBps).toBe(0);
      expect(csvOk.samples[2].inboundBps).toBeNull();
    }

    const xportUrl = new URL(String(fetchMock.mock.calls[0][0]));
    expect(xportUrl.pathname).toBe("/cacti/graph_xport.php");
    expect(xportUrl.searchParams.get("local_graph_id")).toBe("101");
    expect(xportUrl.searchParams.get("graph_start")).toBe(
      String(1765425600 - 1800)
    );
    expect(xportUrl.searchParams.get("graph_end")).toBe("1765425600");

    expect(await client.fetchGraphCsv("Cacti=exp", 101)).toEqual({
      status: "SESSION_EXPIRED",
    });
    expect(await client.fetchGraphCsv("Cacti=exp", 101)).toEqual({
      status: "SESSION_EXPIRED",
    });
  });

  it("checks Cacti reachability in checkHealth", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response(loginHtml, { status: 200 }))
      .mockRejectedValueOnce(new Error("connect ECONNREFUSED"));

    const client = createCactiClient({
      baseUrl: "http://10.10.10.20/cacti",
      fetchFn: fetchMock,
    });

    const healthy = await client.checkHealth();
    expect(healthy.reachable).toBe(true);
    expect(healthy.statusCode).toBe(200);
    expect(healthy.baseUrl).toBe("http://10.10.10.20/cacti");

    const down = await client.checkHealth();
    expect(down.reachable).toBe(false);
    expect(down.statusCode).toBeNull();
    expect(down.error).toContain("ECONNREFUSED");
  });
});
