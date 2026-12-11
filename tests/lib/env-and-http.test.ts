import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";

describe("env & http helpers", () => {
  it("rejects non-http/https CACTI_BASE_URL or short SESSION_ENCRYPTION_KEY and defaults MONITOR_INTERVAL_SEC to 60", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://u:p@localhost:5432/db",
        CACTI_BASE_URL: "ftp://cacti.local",
        SESSION_ENCRYPTION_KEY: "short",
      })
    ).toThrow();

    const okEnv = parseEnv({
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      CACTI_BASE_URL: "http://10.10.10.20/cacti/",
      SESSION_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    });
    expect(okEnv.CACTI_BASE_URL).toBe("http://10.10.10.20/cacti");
    expect(okEnv.MONITOR_INTERVAL_SEC).toBe(60);
    expect(okEnv.SESSION_TTL_HOURS).toBe(8);
  });

  it("accepts 32-byte UTF-8 SESSION_ENCRYPTION_KEY and https CACTI_BASE_URL", () => {
    const okEnv = parseEnv({
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      CACTI_BASE_URL: "https://cacti.passnet.internal///",
      SESSION_ENCRYPTION_KEY: "this-is-a-32-byte-utf8-secret-ky",
      SESSION_TTL_HOURS: "12",
      MONITOR_INTERVAL_SEC: "90",
      CACTI_RRA_MAP: "",
    });
    expect(okEnv.CACTI_BASE_URL).toBe("https://cacti.passnet.internal");
    expect(okEnv.SESSION_TTL_HOURS).toBe(12);
    expect(okEnv.MONITOR_INTERVAL_SEC).toBe(90);
    expect(okEnv.CACTI_RRA_MAP).toBeUndefined();
  });

  it("enforces Origin matching Host on mutating requests", () => {
    const okReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "POST",
      headers: { host: "mrtg.passnet.id", origin: "https://mrtg.passnet.id" },
    });
    const evilReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "POST",
      headers: { host: "mrtg.passnet.id", origin: "https://evil.example" },
    });
    const nullOriginReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "DELETE",
      headers: { host: "mrtg.passnet.id", origin: "null" },
    });
    const getReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "GET",
      headers: { host: "mrtg.passnet.id" },
    });
    const crossSiteGetReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "GET",
      headers: { host: "mrtg.passnet.id", "sec-fetch-site": "cross-site" },
    });
    const missingOriginReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "POST",
      headers: { host: "mrtg.passnet.id" },
    });
    const sameOriginFetchReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "POST",
      headers: { host: "mrtg.passnet.id", "sec-fetch-site": "same-origin" },
    });
    const schemeMismatchReq = new Request("http://localhost:3000/api/tickets", {
      method: "POST",
      headers: {
        host: "mrtg.passnet.id",
        "x-forwarded-proto": "https",
        origin: "http://mrtg.passnet.id",
      },
    });
    const forwardedProtoOkReq = new Request("http://localhost:3000/api/tickets", {
      method: "POST",
      headers: {
        host: "mrtg.passnet.id",
        "x-forwarded-proto": "https",
        origin: "https://mrtg.passnet.id",
      },
    });
    const spoofedForwardedHostReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "POST",
      headers: {
        host: "mrtg.passnet.id",
        "x-forwarded-host": "evil.example",
        origin: "https://evil.example",
      },
    });
    expect(assertSameOrigin(okReq)).toBe(true);
    expect(assertSameOrigin(evilReq)).toBe(false);
    expect(assertSameOrigin(nullOriginReq)).toBe(false);
    expect(assertSameOrigin(getReq)).toBe(true);
    expect(assertSameOrigin(crossSiteGetReq)).toBe(false);
    expect(assertSameOrigin(missingOriginReq)).toBe(false);
    expect(assertSameOrigin(sameOriginFetchReq)).toBe(true);
    expect(assertSameOrigin(schemeMismatchReq)).toBe(false);
    expect(assertSameOrigin(forwardedProtoOkReq)).toBe(true);
    expect(assertSameOrigin(spoofedForwardedHostReq)).toBe(false);
  });

  it("formats standard ok/error JSON envelopes", async () => {
    const resOk = okJson({ count: 2 }, 201);
    const resErr = errorJson("UNAUTHORIZED", "Silakan masuk.", 401);
    expect(resOk.status).toBe(201);
    expect(await resOk.json()).toEqual({ ok: true, data: { count: 2 } });
    expect(resErr.status).toBe(401);
    expect(await resErr.json()).toEqual({ ok: false, error: { code: "UNAUTHORIZED", message: "Silakan masuk." } });
  });
});
