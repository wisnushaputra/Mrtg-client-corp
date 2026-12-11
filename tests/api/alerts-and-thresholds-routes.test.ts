import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireCustomerSession,
  mockRequireAdminSession,
  mockCreateCactiClient,
  mockPrisma,
} = vi.hoisted(() => {
  const prismaMock = {
    customerCircuit: {
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    circuitThreshold: {
      upsert: vi.fn(),
      update: vi.fn(),
    },
    circuitAlert: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    $transaction: vi.fn(),
  };

  return {
    mockRequireCustomerSession: vi.fn(),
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
    requireCustomerSession: mockRequireCustomerSession,
    requireAdminSession: mockRequireAdminSession,
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: mockPrisma,
}));

vi.mock("@/services/cacti/client", () => ({
  createCactiClient: mockCreateCactiClient,
}));

import { GET as customerAlertsGet } from "@/app/api/alerts/route";
import { GET as adminAlertsGet } from "@/app/api/admin/alerts/route";
import { POST as adminCheckNowPost } from "@/app/api/admin/alerts/check-now/route";
import { PATCH as adminThresholdPatch } from "@/app/api/admin/circuits/[circuitId]/threshold/route";

function makeCustomerAuth(customerId = "cust_1") {
  return {
    ok: true as const,
    session: {
      id: "sess_cust_1",
      role: "CUSTOMER" as const,
      customerId,
      cactiCookie: "Cacti=secret-cacti-cookie",
      expiresAt: new Date(Date.now() + 3_600_000),
      customer: {
        id: customerId,
        cactiUsername: "pt-maju",
        companyName: "PT Maju",
        picName: "Budi",
        picPhone: "08123456789",
        isActive: true,
      },
    },
  };
}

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

function makeRawThreshold(overrides: Record<string, unknown> = {}) {
  return {
    id: "thr_1",
    circuitId: "cir_1",
    enabled: true,
    minTrafficBps: BigInt(0),
    minDownSeconds: 300,
    maxTrafficBps: BigInt(50_000_000),
    currentState: "UP" as const,
    downSince: null,
    lastSampleAt: new Date("2026-01-01T08:00:00Z"),
    lastInboundBps: BigInt(25_000_000),
    lastOutboundBps: BigInt(10_000_000),
    lastCheckedAt: new Date("2026-01-01T08:00:00Z"),
    updatedAt: new Date("2026-01-01T08:00:00Z"),
    ...overrides,
  };
}

function makeRawAlert(overrides: Record<string, unknown> = {}) {
  return {
    id: "alt_1",
    circuitId: "cir_1",
    customerId: "cust_1",
    alertType: "LINK_DOWN" as const,
    status: "ACTIVE" as const,
    startedAt: new Date("2026-01-01T07:50:00Z"),
    triggeredAt: new Date("2026-01-01T07:56:00Z"),
    resolvedAt: null,
    message: "Link Main Office Jakarta terdeteksi down melebihi batas 300 detik.",
    excludedFromSla: false,
    slaExclusionReason: null,
    createdAt: new Date("2026-01-01T07:56:00Z"),
    updatedAt: new Date("2026-01-01T07:56:00Z"),
    circuit: {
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
      threshold: makeRawThreshold({ currentState: "DOWN" }),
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

describe("Portal Alert & Threshold Config API routes", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      NODE_ENV: "test",
    };
    delete process.env.CACTI_SERVICE_USERNAME;
    delete process.env.CACTI_SERVICE_PASSWORD;
    delete process.env.CACTI_BASE_URL;

    mockPrisma.$transaction.mockImplementation(
      async (cb: (tx: typeof mockPrisma) => Promise<unknown>) => cb(mockPrisma)
    );
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("GET /api/alerts", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const res = await customerAlertsGet(
        new Request("https://mrtg.passnet.id/api/alerts")
      );
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
      expect(mockPrisma.circuitAlert.findMany).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with an Admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const res = await customerAlertsGet(
        new Request("https://mrtg.passnet.id/api/alerts")
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockPrisma.circuitAlert.findMany).not.toHaveBeenCalled();
    });

    it("returns 200 strictly scoped to session.customerId with BigInt-safe DTOs", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth("cust_1"));
      mockPrisma.circuitAlert.findMany.mockResolvedValueOnce([makeRawAlert()]);

      const res = await customerAlertsGet(
        new Request("https://mrtg.passnet.id/api/alerts?customerId=cust_other")
      );
      expect(res.status).toBe(200);
      expect(mockPrisma.circuitAlert.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { customerId: "cust_1" },
        })
      );

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].customerId).toBe("cust_1");
      expect(body.data[0].circuit.threshold.minTrafficBps).toBe(0);
      expect(body.data[0].circuit.threshold.maxTrafficBps).toBe(50_000_000);
      expect(body.data[0].circuit.threshold.lastInboundBps).toBe(25_000_000);
    });

    it("forwards valid status=ACTIVE|RESOLVED and rejects invalid status with 400 INVALID_QUERY", async () => {
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth("cust_1"));
      mockPrisma.circuitAlert.findMany.mockResolvedValueOnce([]);

      const okRes = await customerAlertsGet(
        new Request("https://mrtg.passnet.id/api/alerts?status=RESOLVED")
      );
      expect(okRes.status).toBe(200);
      expect(mockPrisma.circuitAlert.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { customerId: "cust_1", status: "RESOLVED" },
        })
      );

      const badRes = await customerAlertsGet(
        new Request("https://mrtg.passnet.id/api/alerts?status=DISMISSED")
      );
      expect(badRes.status).toBe(400);
      expect((await badRes.json()).error.code).toBe("INVALID_QUERY");

      const emptyRes = await customerAlertsGet(
        new Request("https://mrtg.passnet.id/api/alerts?status=")
      );
      expect(emptyRes.status).toBe(400);
      expect((await emptyRes.json()).error.code).toBe("INVALID_QUERY");
    });
  });

  describe("GET /api/admin/alerts", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk sebagai Admin NOC.",
      });

      const res = await adminAlertsGet(
        new Request("https://mrtg.passnet.id/api/admin/alerts")
      );
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
      expect(mockPrisma.circuitAlert.findMany).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with a Customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
      });

      const res = await adminAlertsGet(
        new Request("https://mrtg.passnet.id/api/admin/alerts")
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockPrisma.circuitAlert.findMany).not.toHaveBeenCalled();
    });

    it("returns 200 with all alerts and supports status filter", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());
      mockPrisma.circuitAlert.findMany.mockResolvedValueOnce([
        makeRawAlert({
          customer: {
            id: "cust_1",
            cactiUsername: "pt-maju",
            companyName: "PT Maju",
            picName: "Budi",
            picPhone: "08123456789",
          },
        }),
      ]);

      const res = await adminAlertsGet(
        new Request("https://mrtg.passnet.id/api/admin/alerts?status=ACTIVE")
      );
      expect(res.status).toBe(200);
      expect(mockPrisma.circuitAlert.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { status: "ACTIVE" },
        })
      );
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].customer.cactiUsername).toBe("pt-maju");

      const badRes = await adminAlertsGet(
        new Request("https://mrtg.passnet.id/api/admin/alerts?status=INVALID")
      );
      expect(badRes.status).toBe(400);
      expect((await badRes.json()).error.code).toBe("INVALID_QUERY");
    });
  });

  describe("POST /api/admin/alerts/check-now", () => {
    it("rejects cross-origin POST with 403 FORBIDDEN before checking session", async () => {
      const req = new Request("https://mrtg.passnet.id/api/admin/alerts/check-now", {
        method: "POST",
        headers: {
          host: "mrtg.passnet.id",
          origin: "https://evil.example",
        },
      });

      const res = await adminCheckNowPost(req);
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 FORBIDDEN when customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk sebagai Admin NOC.",
      });
      const unauthRes = await adminCheckNowPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/alerts/check-now"
        )
      );
      expect(unauthRes.status).toBe(401);

      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
      });
      const custRes = await adminCheckNowPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/alerts/check-now"
        )
      );
      expect(custRes.status).toBe(403);
      expect((await custRes.json()).error.code).toBe("FORBIDDEN");
    });

    it("returns skippedReason when Cacti service credentials are not configured", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());

      const res = await adminCheckNowPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/alerts/check-now"
        )
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        ok: true,
        data: {
          checked: 0,
          openedAlerts: 0,
          resolvedAlerts: 0,
          skippedReason: "CACTI_SERVICE_NOT_CONFIGURED",
        },
      });
    });

    it("returns checked/openedAlerts/resolvedAlerts counts when monitoring pass runs", async () => {
      process.env.CACTI_SERVICE_USERNAME = "noc-poller";
      process.env.CACTI_SERVICE_PASSWORD = "super-secret-password";
      process.env.CACTI_BASE_URL = "https://cacti.internal.example/cacti";

      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerCircuit.findMany.mockResolvedValueOnce([
        {
          id: "cir_1",
          customerId: "cust_1",
          cactiGraphId: 101,
          cactiRawTitle: "PT Maju - Metro 100M",
          displayAlias: "Main Office Jakarta",
          isActive: true,
          customer: { id: "cust_1", isActive: true },
          threshold: makeRawThreshold({
            currentState: "UP",
            lastSampleAt: null,
            minTrafficBps: BigInt(0),
            minDownSeconds: 300,
          }),
        },
      ]);
      mockPrisma.circuitAlert.findFirst.mockResolvedValueOnce(null);
      mockPrisma.circuitThreshold.update.mockResolvedValueOnce({});
      mockPrisma.circuitAlert.create.mockResolvedValueOnce({
        id: "alt_new",
        circuitId: "cir_1",
        customerId: "cust_1",
        alertType: "LINK_DOWN",
        status: "ACTIVE",
        startedAt: new Date("2026-01-01T08:00:00Z"),
        triggeredAt: new Date("2026-01-01T08:06:00Z"),
        message: "Link Main Office Jakarta terdeteksi down melebihi batas 300 detik.",
      });

      mockCreateCactiClient.mockReturnValueOnce({
        login: vi.fn().mockResolvedValue({
          status: "OK",
          cookieHeader: "Cacti=svc-cookie",
        }),
        fetchGraphCsv: vi.fn().mockResolvedValue({
          status: "OK",
          samples: [
            {
              timestamp: new Date("2026-01-01T08:00:00Z"),
              inboundBps: 0,
              outboundBps: 0,
            },
            {
              timestamp: new Date("2026-01-01T08:06:00Z"),
              inboundBps: 0,
              outboundBps: 0,
            },
          ],
        }),
      });

      const res = await adminCheckNowPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/alerts/check-now"
        )
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body).toEqual({
        ok: true,
        data: {
          checked: 1,
          openedAlerts: 1,
          resolvedAlerts: 0,
        },
      });
    });

    it("sanitizes unexpected errors without leaking CACTI_BASE_URL or service credentials", async () => {
      process.env.CACTI_SERVICE_USERNAME = "noc-poller";
      process.env.CACTI_SERVICE_PASSWORD = "super-secret-password";
      process.env.CACTI_BASE_URL = "https://cacti.internal.example/cacti";

      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerCircuit.findMany.mockResolvedValueOnce([
        {
          id: "cir_1",
          customerId: "cust_1",
          cactiGraphId: 101,
          cactiRawTitle: "PT Maju - Metro 100M",
          displayAlias: null,
          isActive: true,
          customer: { id: "cust_1", isActive: true },
          threshold: makeRawThreshold(),
        },
      ]);
      mockCreateCactiClient.mockReturnValueOnce({
        login: vi
          .fn()
          .mockRejectedValue(
            new Error(
              "connect ECONNREFUSED https://cacti.internal.example/cacti user=noc-poller pass=super-secret-password"
            )
          ),
      });

      const res = await adminCheckNowPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/alerts/check-now"
        )
      );
      expect(res.status).toBe(502);
      const text = await res.text();
      expect(text).not.toContain("cacti.internal.example");
      expect(text).not.toContain("noc-poller");
      expect(text).not.toContain("super-secret-password");
      const parsed = JSON.parse(text);
      expect(parsed.ok).toBe(false);
    });
  });

  describe("PATCH /api/admin/circuits/[circuitId]/threshold", () => {
    it("rejects cross-origin PATCH with 403 FORBIDDEN before checking session", async () => {
      const req = new Request(
        "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            host: "mrtg.passnet.id",
            origin: "https://evil.example",
          },
          body: JSON.stringify({ minDownSeconds: 300 }),
        }
      );

      const res = await adminThresholdPatch(req, {
        params: Promise.resolve({ circuitId: "cir_1" }),
      });
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 FORBIDDEN for customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk sebagai Admin NOC.",
      });
      const unauthRes = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { minDownSeconds: 300 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(unauthRes.status).toBe(401);

      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
      });
      const custRes = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { minDownSeconds: 300 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(custRes.status).toBe(403);
      expect((await custRes.json()).error.code).toBe("FORBIDDEN");
    });

    it("validates minDownSeconds < 60, negative minTrafficBps, and maxTrafficBps <= minTrafficBps with 400", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const tooLowDown = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { minDownSeconds: 59 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(tooLowDown.status).toBe(400);
      expect((await tooLowDown.json()).error.code).toBe("VALIDATION_ERROR");

      const tooHighDown = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { minDownSeconds: 86401 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(tooHighDown.status).toBe(400);
      expect((await tooHighDown.json()).error.code).toBe("VALIDATION_ERROR");

      const negativeTraffic = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { minTrafficBps: -1 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(negativeTraffic.status).toBe(400);
      expect((await negativeTraffic.json()).error.code).toBe("VALIDATION_ERROR");

      const invalidRange = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { minTrafficBps: 1_000_000, maxTrafficBps: 1_000_000 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(invalidRange.status).toBe(400);
      expect((await invalidRange.json()).error.code).toBe("VALIDATION_ERROR");

      const badJson = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          undefined,
          "{not-valid"
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(badJson.status).toBe(400);
      expect((await badJson.json()).error.code).toBe("VALIDATION_ERROR");

      expect(mockPrisma.circuitThreshold.upsert).not.toHaveBeenCalled();
    });

    it("returns 404 CIRCUIT_NOT_FOUND when circuit does not exist", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerCircuit.findUnique.mockResolvedValueOnce(null);

      const res = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_missing/threshold",
          { minDownSeconds: 300, minTrafficBps: 0 }
        ),
        { params: Promise.resolve({ circuitId: "cir_missing" }) }
      );
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("CIRCUIT_NOT_FOUND");
      expect(mockPrisma.circuitThreshold.upsert).not.toHaveBeenCalled();
    });

    it("updates threshold and serializes BigInt fields safely to JSON", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerCircuit.findUnique.mockResolvedValueOnce({
        id: "cir_1",
        customerId: "cust_1",
        isActive: true,
        threshold: makeRawThreshold(),
      });
      mockPrisma.circuitThreshold.upsert.mockResolvedValueOnce(
        makeRawThreshold({
          enabled: true,
          minTrafficBps: BigInt(0),
          minDownSeconds: 300,
          maxTrafficBps: BigInt(100_000_000),
          lastInboundBps: BigInt(45_000_000),
          lastOutboundBps: BigInt(12_000_000),
        })
      );

      const res = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          {
            enabled: true,
            minDownSeconds: 300,
            minTrafficBps: 0,
            maxTrafficBps: 100_000_000,
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );

      expect(res.status).toBe(200);
      expect(mockPrisma.circuitThreshold.upsert).toHaveBeenCalledWith({
        where: { circuitId: "cir_1" },
        create: {
          circuitId: "cir_1",
          enabled: true,
          minTrafficBps: BigInt(0),
          minDownSeconds: 300,
          maxTrafficBps: BigInt(100_000_000),
        },
        update: {
          enabled: true,
          minTrafficBps: BigInt(0),
          minDownSeconds: 300,
          maxTrafficBps: BigInt(100_000_000),
        },
      });

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.circuitId).toBe("cir_1");
      expect(body.data.minDownSeconds).toBe(300);
      expect(body.data.minTrafficBps).toBe(0);
      expect(body.data.maxTrafficBps).toBe(100_000_000);
      expect(body.data.lastInboundBps).toBe(45_000_000);
      expect(body.data.lastOutboundBps).toBe(12_000_000);
    });

    it("rejects partial update when minTrafficBps >= existing maxTrafficBps and allows clearing maxTrafficBps with null", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      mockPrisma.customerCircuit.findUnique.mockResolvedValueOnce({
        id: "cir_1",
        customerId: "cust_1",
        isActive: true,
        threshold: makeRawThreshold({
          minTrafficBps: BigInt(0),
          maxTrafficBps: BigInt(10_000_000),
        }),
      });

      const conflictRes = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { minTrafficBps: 10_000_000 }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(conflictRes.status).toBe(400);
      expect((await conflictRes.json()).error.code).toBe("VALIDATION_ERROR");

      mockPrisma.customerCircuit.findUnique.mockResolvedValueOnce({
        id: "cir_1",
        customerId: "cust_1",
        isActive: true,
        threshold: makeRawThreshold({
          minTrafficBps: BigInt(1_000_000),
          maxTrafficBps: BigInt(10_000_000),
        }),
      });
      mockPrisma.circuitThreshold.upsert.mockResolvedValueOnce(
        makeRawThreshold({
          minTrafficBps: BigInt(1_000_000),
          maxTrafficBps: null,
        })
      );

      const clearRes = await adminThresholdPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/threshold",
          { maxTrafficBps: null }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(clearRes.status).toBe(200);
      expect((await clearRes.json()).data.maxTrafficBps).toBeNull();
    });
  });
});
