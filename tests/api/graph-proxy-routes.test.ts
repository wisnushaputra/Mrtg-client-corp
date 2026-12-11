import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE_NAME } from "@/services/auth/session";

const {
  mockRequireCustomerSession,
  mockRevokeSessionById,
  mockListCustomerCircuits,
  mockAssertCustomerOwnsCircuit,
  mockSyncCustomerFromCacti,
  mockCreateCactiClient,
} = vi.hoisted(() => ({
  mockRequireCustomerSession: vi.fn(),
  mockRevokeSessionById: vi.fn(),
  mockListCustomerCircuits: vi.fn(),
  mockAssertCustomerOwnsCircuit: vi.fn(),
  mockSyncCustomerFromCacti: vi.fn(),
  mockCreateCactiClient: vi.fn(),
}));

vi.mock("@/services/auth/session", async () => {
  const actual = await vi.importActual<typeof import("@/services/auth/session")>(
    "@/services/auth/session"
  );
  return {
    ...actual,
    requireCustomerSession: mockRequireCustomerSession,
    revokeSessionById: mockRevokeSessionById,
  };
});

vi.mock("@/services/customers/service", () => ({
  listCustomerCircuits: mockListCustomerCircuits,
  assertCustomerOwnsCircuit: mockAssertCustomerOwnsCircuit,
  syncCustomerFromCacti: mockSyncCustomerFromCacti,
}));

vi.mock("@/services/cacti/client", () => ({
  createCactiClient: mockCreateCactiClient,
}));

import { GET as listCircuitsGet } from "@/app/api/circuits/route";
import { POST as syncCircuitsPost } from "@/app/api/circuits/sync/route";
import { GET as graphProxyGet } from "@/app/api/graphs/[circuitId]/route";

function makeCustomerAuth(overrides: Record<string, unknown> = {}) {
  return {
    ok: true as const,
    session: {
      id: "sess_cust_1",
      role: "CUSTOMER" as const,
      customerId: "cust_1",
      cactiCookie: "Cacti=secret-cacti-cookie",
      expiresAt: new Date(Date.now() + 3_600_000),
      customer: {
        id: "cust_1",
        cactiUsername: "pt-maju",
        companyName: "PT Maju",
        picName: "Budi",
        picPhone: "08123456789",
        isActive: true,
      },
      ...overrides,
    },
  };
}

function makeSerializedCircuit(overrides: Record<string, unknown> = {}) {
  return {
    id: "cir_1",
    customerId: "cust_1",
    cactiGraphId: 101,
    cactiRawTitle: "PT Maju - Metro Ethernet 100M",
    displayAlias: "Main Office Jakarta",
    description: "Primary fiber link",
    source: "SYNCED" as const,
    targetSlaPercent: 99.5,
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    threshold: {
      id: "thr_1",
      circuitId: "cir_1",
      enabled: true,
      minTrafficBps: 100_000,
      minDownSeconds: 300,
      maxTrafficBps: null,
      currentState: "UP" as const,
      downSince: null,
      lastSampleAt: new Date("2026-01-01T01:00:00Z"),
      lastInboundBps: 45_000_000,
      lastOutboundBps: 12_000_000,
      lastCheckedAt: new Date("2026-01-01T01:00:00Z"),
      updatedAt: new Date("2026-01-01T01:00:00Z"),
    },
    ...overrides,
  };
}

function makeSameOriginPost(url: string): Request {
  const parsed = new URL(url);
  return new Request(url, {
    method: "POST",
    headers: {
      host: parsed.host,
      origin: parsed.origin,
    },
  });
}

describe("Customer Circuits & Graph Proxy API routes", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("GET /api/circuits", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const res = await listCircuitsGet();
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({
        ok: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Silakan masuk terlebih dahulu.",
        },
      });
      expect(mockListCustomerCircuits).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with an Admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const res = await listCircuitsGet();
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("FORBIDDEN");
      expect(mockListCustomerCircuits).not.toHaveBeenCalled();
    });

    it("returns 200 with customer circuits and serialized threshold", async () => {
      const circuits = [makeSerializedCircuit()];
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockListCustomerCircuits.mockResolvedValueOnce(circuits);

      const res = await listCircuitsGet();
      expect(res.status).toBe(200);
      expect(mockListCustomerCircuits).toHaveBeenCalledWith("cust_1");

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].id).toBe("cir_1");
      expect(body.data[0].threshold.minTrafficBps).toBe(100_000);
      expect(body.data[0].threshold.currentState).toBe("UP");
    });
  });

  describe("POST /api/circuits/sync", () => {
    it("rejects cross-origin POST with 403 FORBIDDEN before checking session", async () => {
      const req = new Request("https://mrtg.passnet.id/api/circuits/sync", {
        method: "POST",
        headers: {
          host: "mrtg.passnet.id",
          origin: "https://evil.example",
        },
      });

      const res = await syncCircuitsPost(req);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("FORBIDDEN");
      expect(mockRequireCustomerSession).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 when admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const unauthRes = await syncCircuitsPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/circuits/sync")
      );
      expect(unauthRes.status).toBe(401);
      expect((await unauthRes.json()).error.code).toBe("UNAUTHORIZED");

      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const adminRes = await syncCircuitsPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/circuits/sync")
      );
      expect(adminRes.status).toBe(403);
      expect((await adminRes.json()).error.code).toBe("FORBIDDEN");
    });

    it("revokes DB session, clears cookie, and returns 401 CACTI_SESSION_EXPIRED when cactiCookie is missing", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(
        makeCustomerAuth({ cactiCookie: "" })
      );

      const res = await syncCircuitsPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/circuits/sync")
      );
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("CACTI_SESSION_EXPIRED");
      expect(mockRevokeSessionById).toHaveBeenCalledWith("sess_cust_1");
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(setCookie).toContain("Max-Age=0");
      expect(mockCreateCactiClient).not.toHaveBeenCalled();
    });

    it("revokes DB session, clears cookie, and returns 401 CACTI_SESSION_EXPIRED when Cacti session expires", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockCreateCactiClient.mockReturnValue({
        fetchAllowedGraphs: vi.fn().mockResolvedValue({
          status: "SESSION_EXPIRED",
        }),
      });

      const res = await syncCircuitsPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/circuits/sync")
      );
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("CACTI_SESSION_EXPIRED");
      expect(mockRevokeSessionById).toHaveBeenCalledWith("sess_cust_1");
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(setCookie).toContain("Max-Age=0");
      expect(mockSyncCustomerFromCacti).not.toHaveBeenCalled();
    });

    it("returns 502 CACTI_UNREACHABLE without leaking internal URL when Cacti fails", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockCreateCactiClient.mockReturnValue({
        fetchAllowedGraphs: vi
          .fn()
          .mockRejectedValue(new Error("connect ECONNREFUSED 10.10.10.20:80")),
      });

      const res = await syncCircuitsPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/circuits/sync")
      );
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("CACTI_UNREACHABLE");
      expect(JSON.stringify(body)).not.toContain("10.10.10.20");
    });

    it("syncs graphs from Cacti and returns 200 with updated circuits", async () => {
      const graphs = [
        { cactiGraphId: 101, cactiRawTitle: "PT Maju - Metro Ethernet 100M" },
      ];
      const updatedCircuits = [makeSerializedCircuit()];
      const fetchAllowedGraphs = vi.fn().mockResolvedValue({
        status: "OK",
        graphs,
      });

      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockCreateCactiClient.mockReturnValue({ fetchAllowedGraphs });
      mockSyncCustomerFromCacti.mockResolvedValueOnce({
        customer: { id: "cust_1", cactiUsername: "pt-maju" },
        circuits: updatedCircuits,
      });

      const res = await syncCircuitsPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/circuits/sync")
      );
      expect(res.status).toBe(200);
      expect(fetchAllowedGraphs).toHaveBeenCalledWith("Cacti=secret-cacti-cookie");
      expect(mockSyncCustomerFromCacti).toHaveBeenCalledWith("pt-maju", graphs);

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].id).toBe("cir_1");
    });
  });

  describe("GET /api/graphs/[circuitId]", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const res = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
    });

    it("returns 403 FORBIDDEN when called with an Admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const res = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
    });

    it("returns 400 INVALID_RANGE when range is missing or invalid", async () => {
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth());

      const invalidRes = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=year"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(invalidRes.status).toBe(400);
      expect((await invalidRes.json()).error.code).toBe("INVALID_RANGE");

      const missingRes = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(missingRes.status).toBe(400);
      expect((await missingRes.json()).error.code).toBe("INVALID_RANGE");
      expect(mockAssertCustomerOwnsCircuit).not.toHaveBeenCalled();
      expect(mockCreateCactiClient).not.toHaveBeenCalled();
    });

    it("enforces anti-IDOR and returns 404 CIRCUIT_NOT_FOUND without calling Cacti for foreign circuit", async () => {
      const fetchGraphImage = vi.fn();
      mockCreateCactiClient.mockReturnValue({ fetchGraphImage });
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth());

      mockAssertCustomerOwnsCircuit.mockRejectedValueOnce(
        new Error("CIRCUIT_NOT_FOUND")
      );
      const thrownRes = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_foreign?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_foreign" }) }
      );
      expect(thrownRes.status).toBe(404);
      expect((await thrownRes.json()).error.code).toBe("CIRCUIT_NOT_FOUND");
      expect(mockAssertCustomerOwnsCircuit).toHaveBeenCalledWith(
        "cust_1",
        "cir_foreign"
      );
      expect(fetchGraphImage).not.toHaveBeenCalled();

      mockAssertCustomerOwnsCircuit.mockResolvedValueOnce(null);
      const nullRes = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_foreign2?range=weekly"),
        { params: Promise.resolve({ circuitId: "cir_foreign2" }) }
      );
      expect(nullRes.status).toBe(404);
      expect((await nullRes.json()).error.code).toBe("CIRCUIT_NOT_FOUND");
      expect(fetchGraphImage).not.toHaveBeenCalled();
    });

    it("streams binary PNG bytes with private no-store cache and strict security headers when Cacti returns OK", async () => {
      const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const fetchGraphImage = vi.fn().mockResolvedValue({
        status: "OK",
        contentType: "image/png",
        data: pngBytes,
      });

      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockAssertCustomerOwnsCircuit.mockResolvedValueOnce(
        makeSerializedCircuit({ cactiGraphId: 512 })
      );
      mockCreateCactiClient.mockReturnValue({ fetchGraphImage });

      const res = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=30d"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toBe(
        "default-src 'none'; sandbox"
      );
      expect(fetchGraphImage).toHaveBeenCalledWith(
        "Cacti=secret-cacti-cookie",
        512,
        "30d"
      );

      const bodyBytes = new Uint8Array(await res.arrayBuffer());
      expect(bodyBytes).toEqual(pngBytes);
    });

    it("normalizes parameterized raster Content-Type and sets Content-Security-Policy on 200", async () => {
      const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
      const fetchGraphImage = vi.fn().mockResolvedValue({
        status: "OK",
        contentType: "IMAGE/PNG; charset=binary",
        data: pngBytes,
      });

      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockAssertCustomerOwnsCircuit.mockResolvedValueOnce(makeSerializedCircuit());
      mockCreateCactiClient.mockReturnValue({ fetchGraphImage });

      const res = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toBe("image/png");
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toBe(
        "default-src 'none'; sandbox"
      );
    });

    it("returns 502 CACTI_UNREACHABLE when client returns image/svg+xml", async () => {
      const fetchGraphImage = vi.fn().mockResolvedValue({
        status: "OK",
        contentType: "image/svg+xml",
        data: new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x3e]),
      });

      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockAssertCustomerOwnsCircuit.mockResolvedValueOnce(makeSerializedCircuit());
      mockCreateCactiClient.mockReturnValue({ fetchGraphImage });

      const res = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );

      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("CACTI_UNREACHABLE");
    });

    it("returns 502 CACTI_UNREACHABLE when client returns an empty 0-byte image payload", async () => {
      const fetchGraphImage = vi.fn().mockResolvedValue({
        status: "OK",
        contentType: "image/png",
        data: new Uint8Array(0),
      });

      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockAssertCustomerOwnsCircuit.mockResolvedValueOnce(makeSerializedCircuit());
      mockCreateCactiClient.mockReturnValue({ fetchGraphImage });

      const res = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );

      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("CACTI_UNREACHABLE");
    });

    it("revokes DB session, clears cookie, and returns 401 CACTI_SESSION_EXPIRED when upstream returns SESSION_EXPIRED", async () => {
      const fetchGraphImage = vi.fn().mockResolvedValue({
        status: "SESSION_EXPIRED",
      });

      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockAssertCustomerOwnsCircuit.mockResolvedValueOnce(makeSerializedCircuit());
      mockCreateCactiClient.mockReturnValue({ fetchGraphImage });

      const res = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );

      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({
        ok: false,
        error: {
          code: "CACTI_SESSION_EXPIRED",
          message: expect.any(String),
        },
      });
      expect(mockRevokeSessionById).toHaveBeenCalledWith("sess_cust_1");
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(setCookie).toContain("Max-Age=0");
    });

    it("returns 502 CACTI_UNREACHABLE without leaking internal URL when upstream throws or fails", async () => {
      const fetchGraphImage = vi
        .fn()
        .mockRejectedValueOnce(new Error("connect ETIMEDOUT http://10.10.10.20/cacti"))
        .mockResolvedValueOnce({
          status: "UPSTREAM_UNAVAILABLE",
          message: "http://10.10.10.20/cacti returned 503",
          statusCode: 503,
        });

      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth());
      mockAssertCustomerOwnsCircuit.mockResolvedValue(makeSerializedCircuit());
      mockCreateCactiClient.mockReturnValue({ fetchGraphImage });

      const throwRes = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=daily"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(throwRes.status).toBe(502);
      const throwBody = await throwRes.json();
      expect(throwBody.ok).toBe(false);
      expect(throwBody.error.code).toBe("CACTI_UNREACHABLE");
      expect(JSON.stringify(throwBody)).not.toContain("10.10.10.20");

      const unavailableRes = await graphProxyGet(
        new Request("https://mrtg.passnet.id/api/graphs/cir_1?range=weekly"),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(unavailableRes.status).toBe(502);
      const unavailableBody = await unavailableRes.json();
      expect(unavailableBody.ok).toBe(false);
      expect(unavailableBody.error.code).toBe("CACTI_UNREACHABLE");
      expect(JSON.stringify(unavailableBody)).not.toContain("10.10.10.20");
    });
  });
});
