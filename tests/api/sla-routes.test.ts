import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireCustomerSession,
  mockRequireAdminSession,
  mockPrisma,
} = vi.hoisted(() => {
  const prismaMock = {
    customerCircuit: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
    },
    circuitAlert: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    slaManualEvent: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
  };

  return {
    mockRequireCustomerSession: vi.fn(),
    mockRequireAdminSession: vi.fn(),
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

import { GET as customerSlaGet } from "@/app/api/sla/route";
import { GET as customerSlaExportGet } from "@/app/api/sla/export/route";
import { GET as adminSlaGet } from "@/app/api/admin/sla/route";
import { GET as adminSlaExportGet } from "@/app/api/admin/sla/export/route";
import { PATCH as adminAlertSlaPatch } from "@/app/api/admin/alerts/[alertId]/sla/route";
import { POST as adminCircuitSlaEventPost } from "@/app/api/admin/circuits/[circuitId]/sla-events/route";

function makeCustomerAuth(customerId = "cust_a") {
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

function makeAdminAuth(adminUserId = "adm_1") {
  return {
    ok: true as const,
    session: {
      id: "sess_admin_1",
      role: "ADMIN" as const,
      adminUserId,
      expiresAt: new Date(Date.now() + 3_600_000),
      adminUser: {
        id: adminUserId,
        email: "noc@passnet.id",
        name: "NOC Passnet",
        isActive: true,
      },
    },
  };
}

function makeCircuitRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: "cir_a1",
    customerId: "cust_a",
    cactiGraphId: 101,
    cactiRawTitle: "PT Maju - Metro 100M",
    displayAlias: "Main Office Jakarta",
    description: "Primary link",
    source: "SYNCED" as const,
    targetSlaPercent: 99.5,
    isActive: true,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    customer: {
      id: "cust_a",
      cactiUsername: "pt-maju",
      companyName: "PT Maju",
      isActive: true,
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

describe("Customer & Admin Monthly SLA API routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T05:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("GET /api/sla", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated and 403 FORBIDDEN for Admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const unauthRes = await customerSlaGet(
        new Request("https://mrtg.passnet.id/api/sla?month=2026-11")
      );
      expect(unauthRes.status).toBe(401);
      expect((await unauthRes.json()).error.code).toBe("UNAUTHORIZED");

      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const adminRes = await customerSlaGet(
        new Request("https://mrtg.passnet.id/api/sla?month=2026-11")
      );
      expect(adminRes.status).toBe(403);
      expect((await adminRes.json()).error.code).toBe("FORBIDDEN");
      expect(mockPrisma.customerCircuit.findMany).not.toHaveBeenCalled();
    });

    it("rejects future month 2029-01 with 400 FUTURE_MONTH_NOT_ALLOWED", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth("cust_a"));

      const res = await customerSlaGet(
        new Request("https://mrtg.passnet.id/api/sla?month=2029-01")
      );
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("FUTURE_MONTH_NOT_ALLOWED");
      expect(mockPrisma.customerCircuit.findMany).not.toHaveBeenCalled();
    });

    it("rejects malformed or empty month query with 400", async () => {
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth("cust_a"));

      const badRes = await customerSlaGet(
        new Request("https://mrtg.passnet.id/api/sla?month=2026-13")
      );
      expect(badRes.status).toBe(400);
      expect((await badRes.json()).error.code).toBe("INVALID_MONTH");

      const emptyRes = await customerSlaGet(
        new Request("https://mrtg.passnet.id/api/sla?month=")
      );
      expect(emptyRes.status).toBe(400);
      const emptyBody = await emptyRes.json();
      expect(["INVALID_MONTH", "VALIDATION_ERROR"]).toContain(
        emptyBody.error.code
      );
    });

    it("scopes SLA query to session.customerId and returns 404 CIRCUIT_NOT_FOUND for foreign circuitId (anti-IDOR)", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth("cust_a"));
      mockPrisma.customerCircuit.findFirst.mockResolvedValueOnce(null);

      const res = await customerSlaGet(
        new Request(
          "https://mrtg.passnet.id/api/sla?month=2026-11&circuitId=cir_b_secret"
        )
      );

      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("CIRCUIT_NOT_FOUND");
      expect(mockPrisma.customerCircuit.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            id: "cir_b_secret",
            customerId: "cust_a",
            isActive: true,
          },
        })
      );
      expect(mockPrisma.customerCircuit.findMany).not.toHaveBeenCalled();
    });

    it("defaults month to current WIB YYYY-MM across UTC midnight boundary and returns 200", async () => {
      // 2026-11-30T20:00:00Z is 2026-12-01T03:00:00+07:00 (WIB December)
      vi.setSystemTime(new Date("2026-11-30T20:00:00Z"));
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth("cust_a"));
      mockPrisma.customerCircuit.findMany.mockResolvedValueOnce([
        makeCircuitRecord(),
      ]);
      mockPrisma.circuitAlert.findMany.mockResolvedValueOnce([]);
      mockPrisma.slaManualEvent.findMany.mockResolvedValueOnce([]);

      const res = await customerSlaGet(
        new Request("https://mrtg.passnet.id/api/sla?customerId=cust_other")
      );
      expect(res.status).toBe(200);
      expect(mockPrisma.customerCircuit.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            customerId: "cust_a",
            isActive: true,
          },
        })
      );

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.month).toBe("2026-12");
      expect(body.data.reports).toHaveLength(1);
      expect(body.data.reports[0].circuitId).toBe("cir_a1");
      expect(body.data.reports[0].slaPercent).toBe(100);
    });
  });

  describe("GET /api/sla/export", () => {
    it("returns 401 when unauthenticated and 403 for Admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });
      const unauthRes = await customerSlaExportGet(
        new Request("https://mrtg.passnet.id/api/sla/export?month=2026-11&format=csv")
      );
      expect(unauthRes.status).toBe(401);

      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });
      const adminRes = await customerSlaExportGet(
        new Request("https://mrtg.passnet.id/api/sla/export?month=2026-11&format=csv")
      );
      expect(adminRes.status).toBe(403);
    });

    it("rejects unsupported export format with 400 and future month with 400 FUTURE_MONTH_NOT_ALLOWED", async () => {
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth("cust_a"));

      const xlsxRes = await customerSlaExportGet(
        new Request("https://mrtg.passnet.id/api/sla/export?month=2026-11&format=xlsx")
      );
      expect(xlsxRes.status).toBe(400);
      expect((await xlsxRes.json()).error.code).toBe("VALIDATION_ERROR");

      const futureRes = await customerSlaExportGet(
        new Request("https://mrtg.passnet.id/api/sla/export?month=2029-01&format=csv")
      );
      expect(futureRes.status).toBe(400);
      expect((await futureRes.json()).error.code).toBe("FUTURE_MONTH_NOT_ALLOWED");
    });

    it("returns CSV attachment headers and neutralizes CSV formula injection cells", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth("cust_a"));
      mockPrisma.customerCircuit.findMany.mockResolvedValueOnce([
        makeCircuitRecord({
          displayAlias: "=CMD('calc')",
          customer: {
            id: "cust_a",
            cactiUsername: "pt-maju",
            companyName: "+SUM(A1:A2)",
            isActive: true,
          },
        }),
      ]);
      mockPrisma.circuitAlert.findMany.mockResolvedValueOnce([]);
      mockPrisma.slaManualEvent.findMany.mockResolvedValueOnce([]);

      const res = await customerSlaExportGet(
        new Request("https://mrtg.passnet.id/api/sla/export?month=2026-11&format=csv")
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
      expect(res.headers.get("Content-Disposition")).toBe(
        'attachment; filename="passnet-sla-2026-11.csv"'
      );
      expect(res.headers.get("Cache-Control")).toBe("no-store");

      const csvText = await res.text();
      expect(csvText).toContain("'+SUM(A1:A2)");
      expect(csvText).toContain("'=CMD('calc')");
      expect(csvText).not.toContain(",=CMD");
      expect(csvText).not.toContain(",+SUM");
    });
  });

  describe("GET /api/admin/sla & GET /api/admin/sla/export", () => {
    it("returns 401 when unauthenticated and 403 FORBIDDEN when called by customer", async () => {
      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk sebagai Admin NOC.",
      });
      const unauthRes = await adminSlaGet(
        new Request("https://mrtg.passnet.id/api/admin/sla?month=2026-11")
      );
      expect(unauthRes.status).toBe(401);

      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
      });
      const custRes = await adminSlaGet(
        new Request("https://mrtg.passnet.id/api/admin/sla?month=2026-11")
      );
      expect(custRes.status).toBe(403);
      expect((await custRes.json()).error.code).toBe("FORBIDDEN");

      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
      });
      const custExportRes = await adminSlaExportGet(
        new Request(
          "https://mrtg.passnet.id/api/admin/sla/export?month=2026-11&format=csv"
        )
      );
      expect(custExportRes.status).toBe(403);
      expect((await custExportRes.json()).error.code).toBe("FORBIDDEN");
    });

    it("returns 200 with optional customerId filter and default current WIB month", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerCircuit.findMany.mockResolvedValueOnce([
        makeCircuitRecord({ customerId: "cust_b" }),
      ]);
      mockPrisma.circuitAlert.findMany.mockResolvedValueOnce([]);
      mockPrisma.slaManualEvent.findMany.mockResolvedValueOnce([]);

      const res = await adminSlaGet(
        new Request("https://mrtg.passnet.id/api/admin/sla?customerId=cust_b")
      );

      expect(res.status).toBe(200);
      expect(mockPrisma.customerCircuit.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            isActive: true,
            customerId: "cust_b",
          },
        })
      );
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.month).toBe("2026-12");
      expect(body.data.reports).toHaveLength(1);
    });

    it("exports admin CSV attachment with neutralized cells and rejects invalid format", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const badFormatRes = await adminSlaExportGet(
        new Request(
          "https://mrtg.passnet.id/api/admin/sla/export?month=2026-11&format=json"
        )
      );
      expect(badFormatRes.status).toBe(400);

      mockPrisma.customerCircuit.findMany.mockResolvedValueOnce([
        makeCircuitRecord({
          displayAlias: "@IMPORTXML()",
        }),
      ]);
      mockPrisma.circuitAlert.findMany.mockResolvedValueOnce([]);
      mockPrisma.slaManualEvent.findMany.mockResolvedValueOnce([]);

      const res = await adminSlaExportGet(
        new Request(
          "https://mrtg.passnet.id/api/admin/sla/export?month=2026-11&format=csv"
        )
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/csv; charset=utf-8");
      expect(res.headers.get("Content-Disposition")).toBe(
        'attachment; filename="passnet-sla-2026-11.csv"'
      );
      expect(res.headers.get("Cache-Control")).toBe("no-store");
      const csvText = await res.text();
      expect(csvText).toContain("'@IMPORTXML()");
    });
  });

  describe("PATCH /api/admin/alerts/[alertId]/sla", () => {
    it("rejects cross-origin PATCH with 403 FORBIDDEN before checking session", async () => {
      const req = new Request(
        "https://mrtg.passnet.id/api/admin/alerts/alt_1/sla",
        {
          method: "PATCH",
          headers: {
            "content-type": "application/json",
            host: "mrtg.passnet.id",
            origin: "https://evil.example",
          },
          body: JSON.stringify({ excludedFromSla: true }),
        }
      );

      const res = await adminAlertSlaPatch(req, {
        params: Promise.resolve({ alertId: "alt_1" }),
      });
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called by customer", async () => {
      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
      });

      const res = await adminAlertSlaPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/alerts/alt_1/sla",
          { excludedFromSla: true, slaExclusionReason: "Planned maintenance" }
        ),
        { params: Promise.resolve({ alertId: "alt_1" }) }
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockPrisma.circuitAlert.update).not.toHaveBeenCalled();
    });

    it("returns 400 VALIDATION_ERROR on malformed body and 404 ALERT_NOT_FOUND when missing", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const badBodyRes = await adminAlertSlaPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/alerts/alt_1/sla",
          { excludedFromSla: "yes" }
        ),
        { params: Promise.resolve({ alertId: "alt_1" }) }
      );
      expect(badBodyRes.status).toBe(400);
      expect((await badBodyRes.json()).error.code).toBe("VALIDATION_ERROR");

      mockPrisma.circuitAlert.update.mockRejectedValueOnce({ code: "P2025" });
      const missingRes = await adminAlertSlaPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/alerts/alt_missing/sla",
          { excludedFromSla: true, slaExclusionReason: "Power outage" }
        ),
        { params: Promise.resolve({ alertId: "alt_missing" }) }
      );
      expect(missingRes.status).toBe(404);
      expect((await missingRes.json()).error.code).toBe("ALERT_NOT_FOUND");
    });

    it("updates alert SLA exclusion and returns 200", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.circuitAlert.update.mockResolvedValueOnce({
        id: "alt_1",
        excludedFromSla: true,
        slaExclusionReason: "Maintenance upstream ISP",
      });

      const res = await adminAlertSlaPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/alerts/alt_1/sla",
          {
            excludedFromSla: true,
            slaExclusionReason: "Maintenance upstream ISP",
          }
        ),
        { params: Promise.resolve({ alertId: "alt_1" }) }
      );

      expect(res.status).toBe(200);
      expect(mockPrisma.circuitAlert.update).toHaveBeenCalledWith({
        where: { id: "alt_1" },
        data: {
          excludedFromSla: true,
          slaExclusionReason: "Maintenance upstream ISP",
        },
      });
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.excludedFromSla).toBe(true);
    });
  });

  describe("POST /api/admin/circuits/[circuitId]/sla-events", () => {
    it("rejects cross-origin POST with 403 FORBIDDEN before checking session", async () => {
      const req = new Request(
        "https://mrtg.passnet.id/api/admin/circuits/cir_1/sla-events",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "mrtg.passnet.id",
            origin: "https://evil.example",
          },
          body: JSON.stringify({
            eventType: "MAINTENANCE",
            startedAt: "2026-11-10T01:00:00Z",
            endedAt: "2026-11-10T02:00:00Z",
            reason: "Core router firmware upgrade",
          }),
        }
      );

      const res = await adminCircuitSlaEventPost(req, {
        params: Promise.resolve({ circuitId: "cir_1" }),
      });
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called by customer", async () => {
      mockRequireAdminSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Hanya Admin NOC yang diizinkan.",
      });

      const res = await adminCircuitSlaEventPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/sla-events",
          {
            eventType: "MAINTENANCE",
            startedAt: "2026-11-10T01:00:00Z",
            endedAt: "2026-11-10T02:00:00Z",
            reason: "Core router firmware upgrade",
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
    });

    it("rejects endedAt <= startedAt and short reason with 400 VALIDATION_ERROR", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const equalRes = await adminCircuitSlaEventPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/sla-events",
          {
            eventType: "DOWNTIME",
            startedAt: "2026-11-10T02:00:00Z",
            endedAt: "2026-11-10T02:00:00Z",
            reason: "Fiber cut on backbone",
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(equalRes.status).toBe(400);
      expect((await equalRes.json()).error.code).toBe("VALIDATION_ERROR");

      const reversedRes = await adminCircuitSlaEventPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/sla-events",
          {
            eventType: "MAINTENANCE",
            startedAt: "2026-11-10T03:00:00Z",
            endedAt: "2026-11-10T02:00:00Z",
            reason: "Scheduled splicing",
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(reversedRes.status).toBe(400);
      expect((await reversedRes.json()).error.code).toBe("VALIDATION_ERROR");

      const shortReasonRes = await adminCircuitSlaEventPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/sla-events",
          {
            eventType: "MAINTENANCE",
            startedAt: "2026-11-10T01:00:00Z",
            endedAt: "2026-11-10T02:00:00Z",
            reason: "ab",
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );
      expect(shortReasonRes.status).toBe(400);
      expect((await shortReasonRes.json()).error.code).toBe("VALIDATION_ERROR");
      expect(mockPrisma.slaManualEvent.create).not.toHaveBeenCalled();
    });

    it("returns 404 CIRCUIT_NOT_FOUND when circuit does not exist", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockPrisma.customerCircuit.findUnique.mockResolvedValueOnce(null);

      const res = await adminCircuitSlaEventPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/circuits/cir_missing/sla-events",
          {
            eventType: "DOWNTIME",
            startedAt: "2026-11-10T01:00:00Z",
            endedAt: "2026-11-10T02:00:00Z",
            reason: "Metro switch outage",
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_missing" }) }
      );

      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("CIRCUIT_NOT_FOUND");
    });

    it("creates manual SLA event with createdByAdminId and returns 201", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth("adm_42"));
      mockPrisma.customerCircuit.findUnique.mockResolvedValueOnce(
        makeCircuitRecord({ id: "cir_1", customerId: "cust_a" })
      );
      mockPrisma.slaManualEvent.create.mockResolvedValueOnce({
        id: "evt_1",
        circuitId: "cir_1",
        customerId: "cust_a",
        eventType: "MAINTENANCE",
        startedAt: new Date("2026-11-10T01:00:00Z"),
        endedAt: new Date("2026-11-10T02:00:00Z"),
        countsTowardSla: false,
        reason: "Core router firmware upgrade",
        createdByAdminId: "adm_42",
      });

      const res = await adminCircuitSlaEventPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/circuits/cir_1/sla-events",
          {
            eventType: "MAINTENANCE",
            startedAt: "2026-11-10T01:00:00Z",
            endedAt: "2026-11-10T02:00:00Z",
            reason: "Core router firmware upgrade",
          }
        ),
        { params: Promise.resolve({ circuitId: "cir_1" }) }
      );

      expect(res.status).toBe(201);
      expect(mockPrisma.slaManualEvent.create).toHaveBeenCalledWith({
        data: {
          circuitId: "cir_1",
          customerId: "cust_a",
          eventType: "MAINTENANCE",
          startedAt: new Date("2026-11-10T01:00:00Z"),
          endedAt: new Date("2026-11-10T02:00:00Z"),
          countsTowardSla: false,
          reason: "Core router firmware upgrade",
          createdByAdminId: "adm_42",
        },
      });
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.id).toBe("evt_1");
      expect(body.data.createdByAdminId).toBe("adm_42");
    });
  });
});
