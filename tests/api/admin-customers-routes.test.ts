import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminSession,
  mockCreateCactiClient,
  mockPrisma,
} = vi.hoisted(() => {
  const prismaMock = {
    customerProfile: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    customerCircuit: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    circuitThreshold: {
      upsert: vi.fn(),
    },
  };

  return {
    mockRequireAdminSession: vi.fn(),
    mockCreateCactiClient: vi.fn(),
    mockPrisma: prismaMock,
  };
});

vi.mock("@/services/auth/session", async () => {
  const actual = await vi.importActual<typeof import("@/services/auth/session")>(
    "@/services/auth/session"
  );
  return {
    ...actual,
    requireAdminSession: mockRequireAdminSession,
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/services/cacti/client", () => ({
  createCactiClient: mockCreateCactiClient,
}));

import { GET as adminCustomersGet } from "@/app/api/admin/customers/route";
import { PATCH as adminCustomerPatch } from "@/app/api/admin/customers/[id]/route";
import { POST as adminCustomerCircuitsPost } from "@/app/api/admin/customers/[id]/circuits/route";
import { PATCH as adminCircuitPatch } from "@/app/api/admin/circuits/[circuitId]/route";
import { GET as adminCactiHealthGet } from "@/app/api/admin/cacti/health/route";

function makeAdminAuth() {
  return {
    ok: true as const,
    session: {
      id: "sess_admin_1",
      role: "ADMIN" as const,
      adminUserId: "adm_1",
      expiresAt: new Date(Date.now() + 3_600_000),
      adminUser: {
        id: "adm_1",
        email: "noc@passnet.id",
        name: "NOC Passnet",
        isActive: true,
      },
    },
  };
}

function makeUnauthFailure() {
  return {
    ok: false as const,
    status: 401 as const,
    code: "UNAUTHORIZED" as const,
    message: "Silakan masuk sebagai Admin NOC.",
  };
}

function makeCustomerForbiddenFailure() {
  return {
    ok: false as const,
    status: 403 as const,
    code: "FORBIDDEN" as const,
    message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
  };
}

function makeRawThreshold(overrides: Record<string, unknown> = {}) {
  return {
    id: "thr_1",
    circuitId: "cir_1",
    enabled: true,
    minTrafficBps: BigInt(0),
    minDownSeconds: 300,
    maxTrafficBps: BigInt(100_000_000),
    currentState: "UP" as const,
    downSince: null,
    lastSampleAt: new Date("2026-01-01T08:00:00Z"),
    lastInboundBps: BigInt(45_000_000),
    lastOutboundBps: BigInt(12_000_000),
    lastCheckedAt: new Date("2026-01-01T08:00:00Z"),
    updatedAt: new Date("2026-01-01T08:00:00Z"),
    ...overrides,
  };
}

function makeRawCircuit(overrides: Record<string, unknown> = {}) {
  return {
    id: "cir_1",
    customerId: "cust_1",
    cactiGraphId: 101,
    cactiRawTitle: "PT Maju - Metro 100M",
    displayAlias: "Main Office Jakarta",
    description: "Primary link",
    source: "SYNCED" as const,
    targetSlaPercent: 99.5,
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    threshold: makeRawThreshold(),
    ...overrides,
  };
}

function makeRawCustomer(overrides: Record<string, unknown> = {}) {
  return {
    id: "cust_1",
    cactiUsername: "pt-maju",
    companyName: "PT Maju Bersama",
    picName: "Budi Santoso",
    picPhone: "08123456789",
    isActive: true,
    lastSyncedAt: new Date("2026-01-01T08:00:00Z"),
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T08:00:00Z"),
    circuits: [makeRawCircuit()],
    _count: {
      circuits: 1,
      tickets: 2,
    },
    ...overrides,
  };
}

function makeSameOriginRequest(
  method: "POST" | "PATCH",
  url: string,
  body?: unknown,
  rawBody?: string
): Request {
  const parsed = new URL(url);
  return new Request(url, {
    method,
    headers: {
      "content-type": "application/json",
      host: parsed.host,
      origin: parsed.origin,
    },
    body:
      rawBody !== undefined
        ? rawBody
        : body !== undefined
          ? JSON.stringify(body)
          : undefined,
  });
}

function makeCrossOriginRequest(
  method: "POST" | "PATCH",
  url: string,
  body?: unknown
): Request {
  return new Request(url, {
    method,
    headers: {
      "content-type": "application/json",
      host: "mrtg.passnet.id",
      origin: "https://evil.example",
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("Admin NOC Customer, Circuit Alias/SLA & Cacti Health API routes", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
      CACTI_BASE_URL: "https://cacti-internal.secret.local/cacti",
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("GET /api/admin/customers", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());

      const res = await adminCustomersGet(
        new Request("https://mrtg.passnet.id/api/admin/customers")
      );
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
      expect(mockPrisma.customerProfile.findMany).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with a Customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeCustomerForbiddenFailure());

      const res = await adminCustomersGet(
        new Request("https://mrtg.passnet.id/api/admin/customers")
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockPrisma.customerProfile.findMany).not.toHaveBeenCalled();
    });

    it("returns 200 with BigInt-safe customer list and supports ?search and ?q filters", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());
      mockPrisma.customerProfile.findMany
        .mockResolvedValueOnce([makeRawCustomer()])
        .mockResolvedValueOnce([makeRawCustomer()]);

      const searchRes = await adminCustomersGet(
        new Request("https://mrtg.passnet.id/api/admin/customers?search=maju")
      );
      expect(searchRes.status).toBe(200);
      expect(mockPrisma.customerProfile.findMany).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          where: {
            OR: [
              { cactiUsername: { contains: "maju", mode: "insensitive" } },
              { companyName: { contains: "maju", mode: "insensitive" } },
              { picName: { contains: "maju", mode: "insensitive" } },
              { picPhone: { contains: "maju", mode: "insensitive" } },
            ],
          },
        })
      );

      const searchBody = await searchRes.json();
      expect(searchBody.ok).toBe(true);
      expect(searchBody.data).toHaveLength(1);
      expect(searchBody.data[0].cactiUsername).toBe("pt-maju");
      expect(searchBody.data[0].circuits[0].threshold.minTrafficBps).toBe(0);
      expect(searchBody.data[0].circuits[0].threshold.maxTrafficBps).toBe(100_000_000);
      expect(searchBody.data[0].circuits[0].threshold.lastInboundBps).toBe(45_000_000);

      const qRes = await adminCustomersGet(
        new Request("https://mrtg.passnet.id/api/admin/customers?q=Budi")
      );
      expect(qRes.status).toBe(200);
      expect(mockPrisma.customerProfile.findMany).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          where: {
            OR: [
              { cactiUsername: { contains: "Budi", mode: "insensitive" } },
              { companyName: { contains: "Budi", mode: "insensitive" } },
              { picName: { contains: "Budi", mode: "insensitive" } },
              { picPhone: { contains: "Budi", mode: "insensitive" } },
            ],
          },
        })
      );
    });
  });

  describe("PATCH /api/admin/customers/[id]", () => {
    it("rejects cross-origin PATCH with 403 FORBIDDEN before checking session", async () => {
      const res = await adminCustomerPatch(
        makeCrossOriginRequest("PATCH", "https://mrtg.passnet.id/api/admin/customers/cust_1", {
          companyName: "PT Baru",
        }),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 FORBIDDEN for customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());
      const unauthRes = await adminCustomerPatch(
        makeSameOriginRequest("PATCH", "https://mrtg.passnet.id/api/admin/customers/cust_1", {
          companyName: "PT Baru",
        }),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(unauthRes.status).toBe(401);

      mockRequireAdminSession.mockResolvedValueOnce(makeCustomerForbiddenFailure());
      const custRes = await adminCustomerPatch(
        makeSameOriginRequest("PATCH", "https://mrtg.passnet.id/api/admin/customers/cust_1", {
          companyName: "PT Baru",
        }),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(custRes.status).toBe(403);
      expect((await custRes.json()).error.code).toBe("FORBIDDEN");
    });

    it("returns 400 VALIDATION_ERROR on invalid JSON or invalid fields", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const badJsonRes = await adminCustomerPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/customers/cust_1",
          undefined,
          "{bad-json"
        ),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(badJsonRes.status).toBe(400);
      expect((await badJsonRes.json()).error.code).toBe("VALIDATION_ERROR");

      const badFieldRes = await adminCustomerPatch(
        makeSameOriginRequest("PATCH", "https://mrtg.passnet.id/api/admin/customers/cust_1", {
          isActive: "yes",
        }),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(badFieldRes.status).toBe(400);
      expect((await badFieldRes.json()).error.code).toBe("VALIDATION_ERROR");
      expect(mockPrisma.customerProfile.update).not.toHaveBeenCalled();
    });

    it("returns 404 CUSTOMER_NOT_FOUND when customer does not exist", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerProfile.update.mockRejectedValueOnce({ code: "P2025" });

      const res = await adminCustomerPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/customers/cust_missing",
          { companyName: "PT Baru" }
        ),
        { params: Promise.resolve({ id: "cust_missing" }) }
      );
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("CUSTOMER_NOT_FOUND");
    });

    it("updates customer profile metadata and returns 200", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerProfile.update.mockResolvedValueOnce({
        id: "cust_1",
        cactiUsername: "pt-maju",
        companyName: "PT Maju Sejahtera",
        picName: "Andi",
        picPhone: "081999888777",
        isActive: false,
        lastSyncedAt: new Date("2026-01-01T08:00:00Z"),
        createdAt: new Date("2026-01-01T00:00:00Z"),
        updatedAt: new Date("2026-01-02T00:00:00Z"),
      });

      const res = await adminCustomerPatch(
        makeSameOriginRequest("PATCH", "https://mrtg.passnet.id/api/admin/customers/cust_1", {
          companyName: "PT Maju Sejahtera",
          picName: "Andi",
          picPhone: "081999888777",
          isActive: false,
        }),
        { params: Promise.resolve({ id: "cust_1" }) }
      );

      expect(res.status).toBe(200);
      expect(mockPrisma.customerProfile.update).toHaveBeenCalledWith({
        where: { id: "cust_1" },
        data: {
          companyName: "PT Maju Sejahtera",
          picName: "Andi",
          picPhone: "081999888777",
          isActive: false,
        },
      });
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.companyName).toBe("PT Maju Sejahtera");
      expect(body.data.isActive).toBe(false);
    });
  });

  describe("POST /api/admin/customers/[id]/circuits", () => {
    it("rejects cross-origin POST with 403 FORBIDDEN before checking session", async () => {
      const res = await adminCustomerCircuitsPost(
        makeCrossOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/customers/cust_1/circuits",
          { cactiGraphId: 303 }
        ),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 FORBIDDEN for customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());
      const unauthRes = await adminCustomerCircuitsPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/customers/cust_1/circuits",
          { cactiGraphId: 303 }
        ),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(unauthRes.status).toBe(401);

      mockRequireAdminSession.mockResolvedValueOnce(makeCustomerForbiddenFailure());
      const custRes = await adminCustomerCircuitsPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/customers/cust_1/circuits",
          { cactiGraphId: 303 }
        ),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(custRes.status).toBe(403);
      expect((await custRes.json()).error.code).toBe("FORBIDDEN");
    });

    it("returns 400 VALIDATION_ERROR for non-positive cactiGraphId or targetSlaPercent outside 90..100", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const badGraphRes = await adminCustomerCircuitsPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/customers/cust_1/circuits",
          { cactiGraphId: 0 }
        ),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(badGraphRes.status).toBe(400);
      expect((await badGraphRes.json()).error.code).toBe("VALIDATION_ERROR");

      const badSlaRes = await adminCustomerCircuitsPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/customers/cust_1/circuits",
          { cactiGraphId: 303, targetSlaPercent: 85 }
        ),
        { params: Promise.resolve({ id: "cust_1" }) }
      );
      expect(badSlaRes.status).toBe(400);
      expect((await badSlaRes.json()).error.code).toBe("VALIDATION_ERROR");
      expect(mockPrisma.customerProfile.findUnique).not.toHaveBeenCalled();
    });

    it("returns 404 CUSTOMER_NOT_FOUND when customer does not exist", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerProfile.findUnique.mockResolvedValueOnce(null);

      const res = await adminCustomerCircuitsPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/customers/cust_missing/circuits",
          { cactiGraphId: 303, displayAlias: "Backup Link" }
        ),
        { params: Promise.resolve({ id: "cust_missing" }) }
      );
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("CUSTOMER_NOT_FOUND");
      expect(mockPrisma.customerCircuit.upsert).not.toHaveBeenCalled();
    });

    it("attaches MANUAL_OVERRIDE circuit and returns 201 with serialized threshold", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerProfile.findUnique.mockResolvedValueOnce({
        id: "cust_1",
        cactiUsername: "pt-maju",
      });
      mockPrisma.customerCircuit.findUnique.mockResolvedValueOnce(null);
      mockPrisma.customerCircuit.upsert.mockResolvedValueOnce({
        id: "cir_manual_1",
        customerId: "cust_1",
        cactiGraphId: 303,
        cactiRawTitle: "PT Maju - Backup Link",
        displayAlias: "Backup Surabaya",
        description: "Manual NOC override",
        source: "MANUAL_OVERRIDE",
        targetSlaPercent: 99.8,
        isActive: true,
        createdAt: new Date("2026-01-02T00:00:00Z"),
        updatedAt: new Date("2026-01-02T00:00:00Z"),
      });
      mockPrisma.circuitThreshold.upsert.mockResolvedValueOnce(
        makeRawThreshold({
          id: "thr_manual_1",
          circuitId: "cir_manual_1",
          maxTrafficBps: null,
          lastInboundBps: null,
          lastOutboundBps: null,
        })
      );

      const res = await adminCustomerCircuitsPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/customers/cust_1/circuits",
          {
            cactiGraphId: 303,
            cactiRawTitle: "PT Maju - Backup Link",
            displayAlias: "Backup Surabaya",
            description: "Manual NOC override",
            targetSlaPercent: 99.8,
          }
        ),
        { params: Promise.resolve({ id: "cust_1" }) }
      );

      expect(res.status).toBe(201);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.id).toBe("cir_manual_1");
      expect(body.data.source).toBe("MANUAL_OVERRIDE");
      expect(body.data.displayAlias).toBe("Backup Surabaya");
      expect(body.data.targetSlaPercent).toBe(99.8);
      expect(body.data.threshold.minTrafficBps).toBe(0);
    });
  });

  describe("PATCH /api/admin/circuits/[circuitId]", () => {
    it("rejects cross-origin PATCH with 403 FORBIDDEN before checking session", async () => {
      const res = await adminCircuitPatch(
        makeCrossOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1",
          { displayAlias: "Renamed Link" }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 FORBIDDEN for customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());
      const unauthRes = await adminCircuitPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1",
          { displayAlias: "Renamed Link" }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(unauthRes.status).toBe(401);

      mockRequireAdminSession.mockResolvedValueOnce(makeCustomerForbiddenFailure());
      const custRes = await adminCircuitPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1",
          { displayAlias: "Renamed Link" }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(custRes.status).toBe(403);
      expect((await custRes.json()).error.code).toBe("FORBIDDEN");
    });

    it("updates displayAlias and targetSlaPercent=99.9 with 200 and rejects targetSlaPercent 105 or 50 with 400", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const tooHighRes = await adminCircuitPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1",
          { targetSlaPercent: 105 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(tooHighRes.status).toBe(400);
      expect((await tooHighRes.json()).error.code).toBe("VALIDATION_ERROR");

      const tooLowRes = await adminCircuitPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1",
          { targetSlaPercent: 50 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(tooLowRes.status).toBe(400);
      expect((await tooLowRes.json()).error.code).toBe("VALIDATION_ERROR");
      expect(mockPrisma.customerCircuit.update).not.toHaveBeenCalled();

      mockPrisma.customerCircuit.update.mockResolvedValueOnce(
        makeRawCircuit({
          displayAlias: "HQ Core Metro",
          description: "Dedicated 100Mbps",
          targetSlaPercent: 99.9,
          isActive: true,
        })
      );

      const okRes = await adminCircuitPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1",
          {
            displayAlias: "HQ Core Metro",
            description: "Dedicated 100Mbps",
            targetSlaPercent: 99.9,
            isActive: true,
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(okRes.status).toBe(200);
      expect(mockPrisma.customerCircuit.update).toHaveBeenCalledWith({
        where: { id: "cir_1" },
        data: {
          displayAlias: "HQ Core Metro",
          description: "Dedicated 100Mbps",
          targetSlaPercent: 99.9,
          isActive: true,
        },
        include: { threshold: true },
      });

      const body = await okRes.json();
      expect(body.ok).toBe(true);
      expect(body.data.displayAlias).toBe("HQ Core Metro");
      expect(body.data.targetSlaPercent).toBe(99.9);
      expect(body.data.threshold.minTrafficBps).toBe(0);
    });

    it("returns 404 CIRCUIT_NOT_FOUND when circuit does not exist", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerCircuit.update.mockRejectedValueOnce({ code: "P2025" });

      const res = await adminCircuitPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_missing",
          { displayAlias: "HQ Core Metro" }
        ),
        { params: Promise.resolve({ circuitId: "cir_missing" }) }
      );
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("CIRCUIT_NOT_FOUND");
    });
  });

  describe("GET /api/admin/cacti/health", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());

      const res = await adminCactiHealthGet();
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
      expect(mockCreateCactiClient).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with a Customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeCustomerForbiddenFailure());

      const res = await adminCactiHealthGet();
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockCreateCactiClient).not.toHaveBeenCalled();
    });

    it("reports reachable Cacti health without exposing CACTI_BASE_URL", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockCreateCactiClient.mockReturnValueOnce({
        checkHealth: vi.fn().mockResolvedValue({
          reachable: true,
          statusCode: 200,
          latencyMs: 42,
          baseUrl: "https://cacti-internal.secret.local/cacti",
        }),
      });

      const res = await adminCactiHealthGet();
      expect(res.status).toBe(200);
      const rawText = await res.text();
      expect(rawText).not.toContain("cacti-internal.secret.local");
      expect(rawText).not.toContain("baseUrl");
      expect(JSON.parse(rawText)).toEqual({
        ok: true,
        data: {
          reachable: true,
          statusCode: 200,
          latencyMs: 42,
        },
      });
    });

    it("reports unreachable Cacti health without exposing CACTI_BASE_URL or raw error message", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockCreateCactiClient.mockReturnValueOnce({
        checkHealth: vi.fn().mockResolvedValue({
          reachable: false,
          statusCode: null,
          latencyMs: 10_005,
          baseUrl: "https://cacti-internal.secret.local/cacti",
          error: "connect ECONNREFUSED 10.20.30.40:443 https://cacti-internal.secret.local/cacti",
        }),
      });

      const res = await adminCactiHealthGet();
      expect(res.status).toBe(200);
      const rawText = await res.text();
      expect(rawText).not.toContain("cacti-internal.secret.local");
      expect(rawText).not.toContain("10.20.30.40");
      expect(rawText).not.toContain("ECONNREFUSED");
      expect(rawText).not.toContain("baseUrl");
      expect(rawText).not.toContain("error");
      expect(JSON.parse(rawText)).toEqual({
        ok: true,
        data: {
          reachable: false,
          statusCode: null,
          latencyMs: 10_005,
        },
      });
    });

    it("fails safely to unreachable when checkHealth throws unexpectedly", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockCreateCactiClient.mockReturnValueOnce({
        checkHealth: vi
          .fn()
          .mockRejectedValue(
            new Error("getaddrinfo ENOTFOUND cacti-internal.secret.local")
          ),
      });

      const res = await adminCactiHealthGet();
      expect(res.status).toBe(200);
      const rawText = await res.text();
      expect(rawText).not.toContain("cacti-internal.secret.local");
      expect(rawText).not.toContain("ENOTFOUND");
      expect(JSON.parse(rawText)).toEqual({
        ok: true,
        data: {
          reachable: false,
          statusCode: null,
          latencyMs: 0,
        },
      });
    });
  });
});
