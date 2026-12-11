import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/services/auth/password";
import { resetRateLimit } from "@/services/auth/rate-limit";
import { SESSION_COOKIE_NAME } from "@/services/auth/session";

const {
  mockCookies,
  mockCreateCactiClient,
  mockSyncCustomerFromCacti,
  mockCreateCustomerSession,
  mockCreateAdminSession,
  mockGetSessionFromToken,
  mockRevokeSessionById,
  mockAdminFindUnique,
} = vi.hoisted(() => ({
  mockCookies: vi.fn(),
  mockCreateCactiClient: vi.fn(),
  mockSyncCustomerFromCacti: vi.fn(),
  mockCreateCustomerSession: vi.fn(),
  mockCreateAdminSession: vi.fn(),
  mockGetSessionFromToken: vi.fn(),
  mockRevokeSessionById: vi.fn(),
  mockAdminFindUnique: vi.fn(),
}));

vi.mock("next/headers", () => ({
  cookies: mockCookies,
}));

vi.mock("@/services/cacti/client", () => ({
  createCactiClient: mockCreateCactiClient,
}));

vi.mock("@/services/customers/service", () => ({
  syncCustomerFromCacti: mockSyncCustomerFromCacti,
}));

vi.mock("@/services/auth/session", async () => {
  const actual = await vi.importActual<typeof import("@/services/auth/session")>(
    "@/services/auth/session"
  );
  return {
    ...actual,
    createCustomerSession: mockCreateCustomerSession,
    createAdminSession: mockCreateAdminSession,
    getSessionFromToken: mockGetSessionFromToken,
    revokeSessionById: mockRevokeSessionById,
  };
});

vi.mock("@/lib/prisma", () => ({
  prisma: {
    adminUser: {
      findUnique: mockAdminFindUnique,
    },
  },
}));

import { POST as adminLoginPost } from "@/app/api/auth/admin/login/route";
import { POST as customerLoginPost } from "@/app/api/auth/login/route";
import { POST as logoutPost } from "@/app/api/auth/logout/route";
import { GET as meGet } from "@/app/api/auth/me/route";

const TEST_ENV = {
  DATABASE_URL: "postgresql://user:pass@localhost:5432/passnet",
  CACTI_BASE_URL: "http://10.10.10.20/cacti",
  SESSION_ENCRYPTION_KEY:
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  SESSION_TTL_HOURS: "8",
};

function makeSameOriginPost(
  url: string,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): Request {
  const parsed = new URL(url);
  return new Request(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      host: parsed.host,
      origin: parsed.origin,
      ...extraHeaders,
    },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("Auth API routes", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      ...TEST_ENV,
      NODE_ENV: "test",
    };

    resetRateLimit("customer:203.0.113.10:pt-maju");
    resetRateLimit("customer:10.0.0.1:pt-maju");
    resetRateLimit("customer:203.0.113.11:pt-maju");
    resetRateLimit("customer:203.0.113.55:pt-maju");
    resetRateLimit("customer:unknown:pt-maju");
    resetRateLimit("admin:203.0.113.10:noc@passnet.id");
    resetRateLimit("admin:10.0.0.1:noc@passnet.id");
    resetRateLimit("admin:unknown:noc@passnet.id");

    mockCookies.mockResolvedValue({
      get: vi.fn().mockReturnValue(undefined),
    });
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe("CSRF same-origin enforcement", () => {
    it("rejects cross-origin POST requests with 403 FORBIDDEN on all mutating auth routes", async () => {
      const crossLogin = new Request("https://mrtg.passnet.id/api/auth/login", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          host: "mrtg.passnet.id",
          origin: "https://evil.example",
        },
        body: JSON.stringify({ username: "pt-maju", password: "secret" }),
      });

      const crossAdminLogin = new Request(
        "https://mrtg.passnet.id/api/auth/admin/login",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            host: "mrtg.passnet.id",
            origin: "https://evil.example",
          },
          body: JSON.stringify({ email: "noc@passnet.id", password: "secret" }),
        }
      );

      const crossLogout = new Request("https://mrtg.passnet.id/api/auth/logout", {
        method: "POST",
        headers: {
          host: "mrtg.passnet.id",
          origin: "https://evil.example",
        },
      });

      for (const res of [
        await customerLoginPost(crossLogin),
        await adminLoginPost(crossAdminLogin),
        await logoutPost(crossLogout),
      ]) {
        expect(res.status).toBe(403);
        const payload = await res.json();
        expect(payload.ok).toBe(false);
        expect(payload.error.code).toBe("FORBIDDEN");
      }
    });
  });

  describe("POST /api/auth/login", () => {
    it("returns 400 VALIDATION_ERROR on missing fields or invalid JSON", async () => {
      const missingRes = await customerLoginPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/auth/login", {
          username: "   ",
          password: "",
        })
      );
      expect(missingRes.status).toBe(400);
      expect((await missingRes.json()).error.code).toBe("VALIDATION_ERROR");

      const badJsonRes = await customerLoginPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/auth/login", "{bad-json")
      );
      expect(badJsonRes.status).toBe(400);
      expect((await badJsonRes.json()).error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 429 RATE_LIMITED with Retry-After after 10 failed attempts for same IP and username", async () => {
      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "INVALID_CREDENTIALS",
          message: "Bad credentials",
        }),
      });

      for (let i = 0; i < 10; i += 1) {
        const res = await customerLoginPost(
          makeSameOriginPost(
            "https://mrtg.passnet.id/api/auth/login",
            { username: "pt-maju", password: "wrong" },
            { "x-forwarded-for": "203.0.113.10, 10.0.0.1" }
          )
        );
        expect(res.status).toBe(401);
      }

      const limitedRes = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "wrong" },
          { "x-forwarded-for": "203.0.113.10, 10.0.0.1" }
        )
      );
      expect(limitedRes.status).toBe(429);
      const retryAfter = Number(limitedRes.headers.get("retry-after"));
      expect(retryAfter).toBeGreaterThan(0);
      const payload = await limitedRes.json();
      expect(payload.ok).toBe(false);
      expect(payload.error.code).toBe("RATE_LIMITED");
    });

    it("prioritizes x-real-ip over spoofed x-forwarded-for for rate limiting", async () => {
      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "INVALID_CREDENTIALS",
          message: "Bad credentials",
        }),
      });

      for (let i = 0; i < 10; i += 1) {
        const res = await customerLoginPost(
          makeSameOriginPost(
            "https://mrtg.passnet.id/api/auth/login",
            { username: "pt-maju", password: "wrong" },
            {
              "x-real-ip": "203.0.113.55",
              "x-forwarded-for": `198.51.100.${i + 1}`,
            }
          )
        );
        expect(res.status).toBe(401);
      }

      const blockedRes = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "wrong" },
          {
            "x-real-ip": "203.0.113.55",
            "x-forwarded-for": "198.51.100.250",
          }
        )
      );
      expect(blockedRes.status).toBe(429);
      expect((await blockedRes.json()).error.code).toBe("RATE_LIMITED");
    });

    it("resets rate limit counter after a successful customer login", async () => {
      const loginMock = vi.fn().mockResolvedValue({
        status: "INVALID_CREDENTIALS",
        message: "Bad credentials",
      });
      const fetchAllowedGraphsMock = vi.fn().mockResolvedValue({
        status: "OK",
        graphs: [],
      });
      mockCreateCactiClient.mockReturnValue({
        login: loginMock,
        fetchAllowedGraphs: fetchAllowedGraphsMock,
      });

      for (let i = 0; i < 9; i += 1) {
        const res = await customerLoginPost(
          makeSameOriginPost(
            "https://mrtg.passnet.id/api/auth/login",
            { username: "pt-maju", password: "wrong" },
            { "x-real-ip": "203.0.113.55" }
          )
        );
        expect(res.status).toBe(401);
      }

      loginMock.mockResolvedValueOnce({
        status: "OK",
        cookieHeader: "Cacti=reset-ok",
      });
      mockSyncCustomerFromCacti.mockResolvedValueOnce({
        customer: {
          id: "cust_1",
          cactiUsername: "pt-maju",
          companyName: null,
          picName: null,
          picPhone: null,
          isActive: true,
        },
        circuits: [],
      });
      mockCreateCustomerSession.mockResolvedValueOnce({
        rawToken: "raw-reset-token",
        session: { id: "sess_reset" },
      });

      const okRes = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "correct" },
          { "x-real-ip": "203.0.113.55" }
        )
      );
      expect(okRes.status).toBe(200);

      // Subsequent failed attempts should start from 0 again (not immediately 429)
      for (let i = 0; i < 5; i += 1) {
        const res = await customerLoginPost(
          makeSameOriginPost(
            "https://mrtg.passnet.id/api/auth/login",
            { username: "pt-maju", password: "wrong" },
            { "x-real-ip": "203.0.113.55" }
          )
        );
        expect(res.status).toBe(401);
      }
    });

    it("returns 401 INVALID_CREDENTIALS when Cacti rejects credentials", async () => {
      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "INVALID_CREDENTIALS",
          message: "Invalid Cacti username or password",
        }),
      });

      const res = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "wrong-password" },
          { "x-real-ip": "203.0.113.11" }
        )
      );

      expect(res.status).toBe(401);
      const payload = await res.json();
      expect(payload.ok).toBe(false);
      expect(payload.error.code).toBe("INVALID_CREDENTIALS");
      expect(JSON.stringify(payload)).not.toContain("10.10.10.20");
      expect(JSON.stringify(payload)).not.toContain("wrong-password");

      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "OK",
          cookieHeader: "Cacti=expired-immediately",
        }),
        fetchAllowedGraphs: vi.fn().mockResolvedValue({
          status: "SESSION_EXPIRED",
        }),
      });

      const sessionExpiredRes = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "secret" },
          { "x-real-ip": "203.0.113.11" }
        )
      );
      expect(sessionExpiredRes.status).toBe(401);
      expect((await sessionExpiredRes.json()).error.code).toBe(
        "INVALID_CREDENTIALS"
      );
    });

    it("returns 502 CACTI_UNAVAILABLE when Cacti is unreachable or rejects", async () => {
      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "UPSTREAM_UNAVAILABLE",
          message: "connect ECONNREFUSED 10.10.10.20:80",
        }),
      });

      const resUnavailable = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "secret" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );
      expect(resUnavailable.status).toBe(502);
      const body1 = await resUnavailable.json();
      expect(body1.error.code).toBe("CACTI_UNAVAILABLE");
      expect(JSON.stringify(body1)).not.toContain("10.10.10.20");

      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockRejectedValue(new Error("http://10.10.10.20 timeout")),
      });

      const resRejected = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "secret" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );
      expect(resRejected.status).toBe(502);
      const body2 = await resRejected.json();
      expect(body2.error.code).toBe("CACTI_UNAVAILABLE");
      expect(JSON.stringify(body2)).not.toContain("10.10.10.20");

      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "OK",
          cookieHeader: "Cacti=abc",
        }),
        fetchAllowedGraphs: vi.fn().mockResolvedValue({
          status: "UPSTREAM_UNAVAILABLE",
          message: "http://10.10.10.20 graph_view error",
        }),
      });

      const resGraphsUnavailable = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "secret" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );
      expect(resGraphsUnavailable.status).toBe(502);
      const body3 = await resGraphsUnavailable.json();
      expect(body3.error.code).toBe("CACTI_UNAVAILABLE");
      expect(JSON.stringify(body3)).not.toContain("10.10.10.20");
    });

    it("sets Secure attribute on cookie when NODE_ENV is production", async () => {
      process.env = {
        ...originalEnv,
        ...TEST_ENV,
        NODE_ENV: "production",
      };

      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "OK",
          cookieHeader: "Cacti=prod-cookie",
        }),
        fetchAllowedGraphs: vi.fn().mockResolvedValue({
          status: "OK",
          graphs: [],
        }),
      });
      mockSyncCustomerFromCacti.mockResolvedValue({
        customer: {
          id: "cust_1",
          cactiUsername: "pt-maju",
          companyName: null,
          picName: null,
          picPhone: null,
          isActive: true,
        },
        circuits: [],
      });
      mockCreateCustomerSession.mockResolvedValue({
        rawToken: "prod-token-123",
        session: { id: "sess_prod" },
      });

      const res = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "secret" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );

      expect(res.status).toBe(200);
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie.toLowerCase()).toContain("secure");
    });

    it("returns 403 ACCOUNT_INACTIVE when synced customer is deactivated", async () => {
      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "OK",
          cookieHeader: "Cacti=secret-cookie",
        }),
        fetchAllowedGraphs: vi.fn().mockResolvedValue({
          status: "OK",
          graphs: [{ cactiGraphId: 101, cactiRawTitle: "PT Maju - Main Link" }],
        }),
      });

      mockSyncCustomerFromCacti.mockResolvedValue({
        customer: {
          id: "cust_inactive",
          cactiUsername: "pt-maju",
          companyName: "PT Maju",
          picName: "Budi",
          picPhone: "08123",
          isActive: false,
        },
        circuits: [],
      });

      const res = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "secret" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );

      expect(res.status).toBe(403);
      const payload = await res.json();
      expect(payload.ok).toBe(false);
      expect(payload.error.code).toBe("ACCOUNT_INACTIVE");
      expect(mockCreateCustomerSession).not.toHaveBeenCalled();
      expect(res.headers.get("set-cookie")).toBeNull();
    });

    it("syncs circuits, creates encrypted session, and sets HttpOnly passnet_session cookie on valid Cacti login", async () => {
      const graphs = [
        { cactiGraphId: 101, cactiRawTitle: "PT Maju - Metro Ethernet" },
      ];
      const syncedCircuits = [
        {
          id: "cir_1",
          customerId: "cust_1",
          cactiGraphId: 101,
          cactiRawTitle: "PT Maju - Metro Ethernet",
          displayAlias: "Main Office",
          description: null,
          source: "SYNCED",
          targetSlaPercent: 99.5,
          isActive: true,
          createdAt: new Date("2026-01-01T00:00:00Z"),
          updatedAt: new Date("2026-01-01T00:00:00Z"),
          threshold: null,
        },
      ];

      mockCreateCactiClient.mockReturnValue({
        login: vi.fn().mockResolvedValue({
          status: "OK",
          cookieHeader: "Cacti=cacti-secret-session-xyz",
        }),
        fetchAllowedGraphs: vi.fn().mockResolvedValue({
          status: "OK",
          graphs,
        }),
      });

      mockSyncCustomerFromCacti.mockResolvedValue({
        customer: {
          id: "cust_1",
          cactiUsername: "pt-maju",
          companyName: "PT Maju",
          picName: "Budi",
          picPhone: "08123456789",
          isActive: true,
        },
        circuits: syncedCircuits,
      });

      mockCreateCustomerSession.mockResolvedValue({
        rawToken: "raw-portal-token-123",
        session: { id: "sess_1" },
      });

      const res = await customerLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/login",
          { username: "pt-maju", password: "super-secret-password" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );

      expect(res.status).toBe(200);
      expect(mockSyncCustomerFromCacti).toHaveBeenCalledWith("pt-maju", graphs);
      expect(mockCreateCustomerSession).toHaveBeenCalledWith({
        customerId: "cust_1",
        cactiCookie: "Cacti=cacti-secret-session-xyz",
        ttlHours: 8,
      });

      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=raw-portal-token-123`);
      expect(setCookie.toLowerCase()).toContain("httponly");
      expect(setCookie.toLowerCase()).toContain("samesite=lax");
      expect(setCookie).toContain("Path=/");
      expect(setCookie).toContain("Max-Age=28800");

      const payload = await res.json();
      expect(payload.ok).toBe(true);
      expect(payload.data.role).toBe("CUSTOMER");
      expect(payload.data.customer.cactiUsername).toBe("pt-maju");
      expect(payload.data.circuits).toHaveLength(1);
      const serialized = JSON.stringify(payload);
      expect(serialized).not.toContain("cacti-secret-session-xyz");
      expect(serialized).not.toContain("super-secret-password");
      expect(serialized).not.toContain("10.10.10.20");
    });
  });

  describe("POST /api/auth/admin/login", () => {
    it("returns 400 VALIDATION_ERROR on invalid email, missing password, or malformed JSON", async () => {
      const res = await adminLoginPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/auth/admin/login", {
          email: "not-an-email",
          password: "",
        })
      );
      expect(res.status).toBe(400);
      expect((await res.json()).error.code).toBe("VALIDATION_ERROR");

      const badJsonRes = await adminLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/admin/login",
          "{not-valid-json"
        )
      );
      expect(badJsonRes.status).toBe(400);
      expect((await badJsonRes.json()).error.code).toBe("VALIDATION_ERROR");
    });

    it("returns 401 INVALID_CREDENTIALS for missing, wrong password, or inactive admin", async () => {
      const passwordHash = await hashPassword("correct-admin-pass");

      mockAdminFindUnique.mockResolvedValueOnce(null);
      const missingRes = await adminLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/admin/login",
          { email: "noc@passnet.id", password: "correct-admin-pass" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );
      expect(missingRes.status).toBe(401);
      expect((await missingRes.json()).error.code).toBe("INVALID_CREDENTIALS");

      mockAdminFindUnique.mockResolvedValueOnce({
        id: "adm_1",
        email: "noc@passnet.id",
        name: "NOC Passnet",
        passwordHash,
        isActive: false,
      });
      const inactiveRes = await adminLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/admin/login",
          { email: "noc@passnet.id", password: "correct-admin-pass" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );
      expect(inactiveRes.status).toBe(401);
      expect((await inactiveRes.json()).error.code).toBe("INVALID_CREDENTIALS");

      mockAdminFindUnique.mockResolvedValueOnce({
        id: "adm_1",
        email: "noc@passnet.id",
        name: "NOC Passnet",
        passwordHash,
        isActive: true,
      });
      const wrongPassRes = await adminLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/admin/login",
          { email: "noc@passnet.id", password: "wrong-password" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );
      expect(wrongPassRes.status).toBe(401);
      expect((await wrongPassRes.json()).error.code).toBe("INVALID_CREDENTIALS");
    });

    it("returns 429 RATE_LIMITED with Retry-After after 10 failed admin login attempts", async () => {
      mockAdminFindUnique.mockResolvedValue(null);

      for (let i = 0; i < 10; i += 1) {
        const res = await adminLoginPost(
          makeSameOriginPost(
            "https://mrtg.passnet.id/api/auth/admin/login",
            { email: "NOC@passnet.id", password: "wrong" },
            { "x-forwarded-for": "203.0.113.10" }
          )
        );
        expect(res.status).toBe(401);
      }

      const limitedRes = await adminLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/admin/login",
          { email: "noc@passnet.id", password: "wrong" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );
      expect(limitedRes.status).toBe(429);
      expect(Number(limitedRes.headers.get("retry-after"))).toBeGreaterThan(0);
      expect((await limitedRes.json()).error.code).toBe("RATE_LIMITED");
    });

    it("verifies scrypt passwordHash and sets HttpOnly passnet_session cookie for active admin", async () => {
      const passwordHash = await hashPassword("NocStrongPass123!");
      mockAdminFindUnique.mockResolvedValueOnce({
        id: "adm_1",
        email: "noc@passnet.id",
        name: "NOC Admin",
        passwordHash,
        isActive: true,
      });
      mockCreateAdminSession.mockResolvedValueOnce({
        rawToken: "raw-admin-token-456",
        session: { id: "sess_admin_1" },
      });

      const res = await adminLoginPost(
        makeSameOriginPost(
          "https://mrtg.passnet.id/api/auth/admin/login",
          { email: "NOC@Passnet.id", password: "NocStrongPass123!" },
          { "x-forwarded-for": "203.0.113.10" }
        )
      );

      expect(res.status).toBe(200);
      expect(mockAdminFindUnique).toHaveBeenCalledWith({
        where: { email: "noc@passnet.id" },
      });
      expect(mockCreateAdminSession).toHaveBeenCalledWith({
        adminUserId: "adm_1",
        ttlHours: 8,
      });

      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=raw-admin-token-456`);
      expect(setCookie.toLowerCase()).toContain("httponly");
      expect(setCookie.toLowerCase()).toContain("samesite=lax");

      const payload = await res.json();
      expect(payload).toEqual({
        ok: true,
        data: {
          role: "ADMIN",
          admin: {
            id: "adm_1",
            email: "noc@passnet.id",
            name: "NOC Admin",
            isActive: true,
          },
        },
      });
    });
  });

  describe("POST /api/auth/logout", () => {
    it("revokes active session and clears passnet_session cookie", async () => {
      mockCookies.mockResolvedValueOnce({
        get: vi.fn((name: string) =>
          name === SESSION_COOKIE_NAME ? { value: "raw-token-abc" } : undefined
        ),
      });
      mockGetSessionFromToken.mockResolvedValueOnce({
        id: "sess_99",
        role: "CUSTOMER",
        customerId: "cust_1",
        cactiCookie: "Cacti=abc",
      });

      const res = await logoutPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/auth/logout", {})
      );

      expect(res.status).toBe(200);
      expect(mockGetSessionFromToken).toHaveBeenCalledWith("raw-token-abc");
      expect(mockRevokeSessionById).toHaveBeenCalledWith("sess_99");

      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
      expect(setCookie).toContain("Max-Age=0");
      expect(await res.json()).toEqual({
        ok: true,
        data: { loggedOut: true },
      });
    });

    it("clears cookie and returns loggedOut=true even when no session cookie is present or token is invalid", async () => {
      const res = await logoutPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/auth/logout", {})
      );

      expect(res.status).toBe(200);
      expect(mockRevokeSessionById).not.toHaveBeenCalled();
      const setCookie = res.headers.get("set-cookie") ?? "";
      expect(setCookie).toContain("Max-Age=0");
      expect(await res.json()).toEqual({
        ok: true,
        data: { loggedOut: true },
      });

      mockCookies.mockResolvedValueOnce({
        get: vi.fn((name: string) =>
          name === SESSION_COOKIE_NAME ? { value: "stale-token" } : undefined
        ),
      });
      mockGetSessionFromToken.mockResolvedValueOnce(null);

      const staleRes = await logoutPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/auth/logout", {})
      );
      expect(staleRes.status).toBe(200);
      expect(mockGetSessionFromToken).toHaveBeenCalledWith("stale-token");
      expect(mockRevokeSessionById).not.toHaveBeenCalled();
      expect(staleRes.headers.get("set-cookie") ?? "").toContain("Max-Age=0");
      expect(await staleRes.json()).toEqual({
        ok: true,
        data: { loggedOut: true },
      });
    });
  });

  describe("GET /api/auth/me", () => {
    it("returns 401 UNAUTHORIZED when cookie is missing or session is invalid", async () => {
      const noCookieRes = await meGet();
      expect(noCookieRes.status).toBe(401);
      expect((await noCookieRes.json()).error.code).toBe("UNAUTHORIZED");

      mockCookies.mockResolvedValueOnce({
        get: vi.fn().mockReturnValue({ value: "expired-token" }),
      });
      mockGetSessionFromToken.mockResolvedValueOnce(null);

      const expiredRes = await meGet();
      expect(expiredRes.status).toBe(401);
      expect((await expiredRes.json()).error.code).toBe("UNAUTHORIZED");

      mockCookies.mockResolvedValueOnce({
        get: vi.fn().mockReturnValue({ value: "inactive-cust-token" }),
      });
      mockGetSessionFromToken.mockResolvedValueOnce({
        id: "sess_inactive",
        role: "CUSTOMER",
        customerId: "cust_inactive",
        cactiCookie: "Cacti=x",
        expiresAt: new Date("2026-12-12T00:00:00Z"),
        customer: {
          id: "cust_inactive",
          cactiUsername: "pt-maju",
          companyName: null,
          picName: null,
          picPhone: null,
          isActive: false,
        },
      });

      const inactiveRes = await meGet();
      expect(inactiveRes.status).toBe(401);
      expect((await inactiveRes.json()).error.code).toBe("UNAUTHORIZED");

      mockCookies.mockResolvedValueOnce({
        get: vi.fn().mockReturnValue({ value: "inactive-admin-token" }),
      });
      mockGetSessionFromToken.mockResolvedValueOnce({
        id: "sess_admin_inactive",
        role: "ADMIN",
        adminUserId: "adm_inactive",
        expiresAt: new Date("2026-12-12T00:00:00Z"),
        adminUser: {
          id: "adm_inactive",
          email: "noc@passnet.id",
          name: "NOC Admin",
          isActive: false,
        },
      });

      const inactiveAdminRes = await meGet();
      expect(inactiveAdminRes.status).toBe(401);
      expect((await inactiveAdminRes.json()).error.code).toBe("UNAUTHORIZED");

      mockCookies.mockResolvedValueOnce({
        get: vi.fn().mockReturnValue({ value: "null-admin-token" }),
      });
      mockGetSessionFromToken.mockResolvedValueOnce({
        id: "sess_admin_null",
        role: "ADMIN",
        adminUserId: "adm_missing",
        expiresAt: new Date("2026-12-12T00:00:00Z"),
        adminUser: null,
      });

      const nullAdminRes = await meGet();
      expect(nullAdminRes.status).toBe(401);
      expect((await nullAdminRes.json()).error.code).toBe("UNAUTHORIZED");
    });

    it("returns customer summary without cactiCookie for CUSTOMER session", async () => {
      mockCookies.mockResolvedValueOnce({
        get: vi.fn().mockReturnValue({ value: "valid-cust-token" }),
      });
      mockGetSessionFromToken.mockResolvedValueOnce({
        id: "sess_1",
        role: "CUSTOMER",
        customerId: "cust_1",
        cactiCookie: "Cacti=never-expose-me",
        expiresAt: new Date("2026-12-12T00:00:00Z"),
        customer: {
          id: "cust_1",
          cactiUsername: "pt-maju",
          companyName: "PT Maju",
          picName: "Budi",
          picPhone: "08123",
          isActive: true,
        },
      });

      const res = await meGet();
      expect(res.status).toBe(200);
      const payload = await res.json();
      expect(payload).toEqual({
        ok: true,
        data: {
          role: "CUSTOMER",
          customer: {
            id: "cust_1",
            cactiUsername: "pt-maju",
            companyName: "PT Maju",
            picName: "Budi",
            picPhone: "08123",
            isActive: true,
          },
        },
      });
      expect(JSON.stringify(payload)).not.toContain("never-expose-me");
    });

    it("returns admin summary for ADMIN session", async () => {
      mockCookies.mockResolvedValueOnce({
        get: vi.fn().mockReturnValue({ value: "valid-admin-token" }),
      });
      mockGetSessionFromToken.mockResolvedValueOnce({
        id: "sess_2",
        role: "ADMIN",
        adminUserId: "adm_1",
        expiresAt: new Date("2026-12-12T00:00:00Z"),
        adminUser: {
          id: "adm_1",
          email: "noc@passnet.id",
          name: "NOC Admin",
          isActive: true,
        },
      });

      const res = await meGet();
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        ok: true,
        data: {
          role: "ADMIN",
          admin: {
            id: "adm_1",
            email: "noc@passnet.id",
            name: "NOC Admin",
            isActive: true,
          },
        },
      });
    });
  });
});
