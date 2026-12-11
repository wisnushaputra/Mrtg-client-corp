import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireCustomerSession,
  mockListCustomerTickets,
  mockCreateCustomerTicket,
  mockGetCustomerTicketDetail,
} = vi.hoisted(() => ({
  mockRequireCustomerSession: vi.fn(),
  mockListCustomerTickets: vi.fn(),
  mockCreateCustomerTicket: vi.fn(),
  mockGetCustomerTicketDetail: vi.fn(),
}));

vi.mock("@/services/auth/session", async () => {
  const actual = await vi.importActual<typeof import("@/services/auth/session")>(
    "@/services/auth/session"
  );
  return {
    ...actual,
    requireCustomerSession: mockRequireCustomerSession,
  };
});

vi.mock("@/services/tickets/service", () => ({
  listCustomerTickets: mockListCustomerTickets,
  createCustomerTicket: mockCreateCustomerTicket,
  getCustomerTicketDetail: mockGetCustomerTicketDetail,
}));

import { GET as listTicketsGet, POST as createTicketPost } from "@/app/api/tickets/route";
import { GET as ticketDetailGet } from "@/app/api/tickets/[id]/route";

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

function makeTicket(overrides: Record<string, unknown> = {}) {
  return {
    id: "tkt_1",
    ticketCode: "TKT-0001",
    customerId: "cust_1",
    circuitId: "cir_1",
    category: "LINK_DOWN" as const,
    priority: "URGENT" as const,
    status: "OPEN" as const,
    subject: "Koneksi Metro Jakarta putus total",
    description: "Link down sejak pukul 08:00 WIB dan belum pulih sampai sekarang.",
    picContact: "08123456789",
    resolvedAt: null,
    createdAt: new Date("2026-01-01T08:00:00Z"),
    updatedAt: new Date("2026-01-01T08:00:00Z"),
    circuit: {
      id: "cir_1",
      displayAlias: "Main Office Jakarta",
      cactiRawTitle: "PT Maju - Metro Ethernet 100M",
    },
    replies: [],
    ...overrides,
  };
}

function makeSameOriginPost(
  url: string,
  body: unknown,
  rawBody?: string
): Request {
  const parsed = new URL(url);
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      host: parsed.host,
      origin: parsed.origin,
    },
    body: rawBody !== undefined ? rawBody : JSON.stringify(body),
  });
}

describe("Customer Ticket API routes", () => {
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

  describe("GET /api/tickets", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const res = await listTicketsGet(
        new Request("https://mrtg.passnet.id/api/tickets")
      );
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({
        ok: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Silakan masuk terlebih dahulu.",
        },
      });
      expect(mockListCustomerTickets).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with an Admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const res = await listTicketsGet(
        new Request("https://mrtg.passnet.id/api/tickets")
      );
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("FORBIDDEN");
      expect(mockListCustomerTickets).not.toHaveBeenCalled();
    });

    it("returns 200 with customer tickets filtered strictly by session.customerId", async () => {
      const tickets = [makeTicket()];
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockListCustomerTickets.mockResolvedValueOnce(tickets);

      const res = await listTicketsGet(
        new Request("https://mrtg.passnet.id/api/tickets")
      );
      expect(res.status).toBe(200);
      expect(mockListCustomerTickets).toHaveBeenCalledWith("cust_1", undefined);

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].ticketCode).toBe("TKT-0001");
    });

    it("forwards valid status query parameter to listCustomerTickets", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockListCustomerTickets.mockResolvedValueOnce([
        makeTicket({ status: "IN_PROGRESS" }),
      ]);

      const res = await listTicketsGet(
        new Request("https://mrtg.passnet.id/api/tickets?status=IN_PROGRESS")
      );
      expect(res.status).toBe(200);
      expect(mockListCustomerTickets).toHaveBeenCalledWith(
        "cust_1",
        "IN_PROGRESS"
      );
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data[0].status).toBe("IN_PROGRESS");
    });

    it("returns 400 INVALID_QUERY when status query parameter is invalid", async () => {
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth());

      const badRes = await listTicketsGet(
        new Request("https://mrtg.passnet.id/api/tickets?status=CLOSED")
      );
      expect(badRes.status).toBe(400);
      const badBody = await badRes.json();
      expect(badBody.ok).toBe(false);
      expect(badBody.error.code).toBe("INVALID_QUERY");

      const emptyRes = await listTicketsGet(
        new Request("https://mrtg.passnet.id/api/tickets?status=")
      );
      expect(emptyRes.status).toBe(400);
      expect((await emptyRes.json()).error.code).toBe("INVALID_QUERY");
      expect(mockListCustomerTickets).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/tickets", () => {
    const validPayload = {
      circuitId: "cir_1",
      category: "LINK_DOWN",
      priority: "URGENT",
      subject: "Koneksi Metro Jakarta putus total",
      description: "Link down sejak pukul 08:00 WIB dan belum pulih sampai sekarang.",
      picContact: "08123456789",
    };

    it("rejects cross-origin POST with 403 FORBIDDEN before checking session", async () => {
      const req = new Request("https://mrtg.passnet.id/api/tickets", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          host: "mrtg.passnet.id",
          origin: "https://evil.example",
        },
        body: JSON.stringify(validPayload),
      });

      const res = await createTicketPost(req);
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("FORBIDDEN");
      expect(mockRequireCustomerSession).not.toHaveBeenCalled();
      expect(mockCreateCustomerTicket).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 when admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const unauthRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", validPayload)
      );
      expect(unauthRes.status).toBe(401);
      expect((await unauthRes.json()).error.code).toBe("UNAUTHORIZED");

      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const adminRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", validPayload)
      );
      expect(adminRes.status).toBe(403);
      expect((await adminRes.json()).error.code).toBe("FORBIDDEN");
      expect(mockCreateCustomerTicket).not.toHaveBeenCalled();
    });

    it("returns 400 VALIDATION_ERROR on malformed JSON or invalid field lengths/enums", async () => {
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth());

      const badJsonRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", null, "{bad-json")
      );
      expect(badJsonRes.status).toBe(400);
      expect((await badJsonRes.json()).error.code).toBe("VALIDATION_ERROR");

      const invalidSubjectRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", {
          ...validPayload,
          subject: "Down",
        })
      );
      expect(invalidSubjectRes.status).toBe(400);
      expect((await invalidSubjectRes.json()).error.code).toBe("VALIDATION_ERROR");

      const invalidDescRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", {
          ...validPayload,
          description: "Terlalu",
        })
      );
      expect(invalidDescRes.status).toBe(400);
      expect((await invalidDescRes.json()).error.code).toBe("VALIDATION_ERROR");

      const invalidPicRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", {
          ...validPayload,
          picContact: "12345",
        })
      );
      expect(invalidPicRes.status).toBe(400);
      expect((await invalidPicRes.json()).error.code).toBe("VALIDATION_ERROR");

      const invalidCategoryRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", {
          ...validPayload,
          category: "BILLING",
        })
      );
      expect(invalidCategoryRes.status).toBe(400);
      expect((await invalidCategoryRes.json()).error.code).toBe("VALIDATION_ERROR");

      const invalidPriorityRes = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", {
          ...validPayload,
          priority: "CRITICAL",
        })
      );
      expect(invalidPriorityRes.status).toBe(400);
      expect((await invalidPriorityRes.json()).error.code).toBe("VALIDATION_ERROR");

      expect(mockCreateCustomerTicket).not.toHaveBeenCalled();
    });

    it("returns 404 CIRCUIT_NOT_FOUND when circuitId is foreign or inactive", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockCreateCustomerTicket.mockRejectedValueOnce(
        new Error("CIRCUIT_NOT_FOUND")
      );

      const res = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", {
          ...validPayload,
          circuitId: "cir_foreign",
        })
      );
      expect(res.status).toBe(404);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("CIRCUIT_NOT_FOUND");
    });

    it("creates ticket using session.customerId and returns 201 with TKT-XXXX", async () => {
      const created = makeTicket({ ticketCode: "TKT-0042" });
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockCreateCustomerTicket.mockResolvedValueOnce(created);

      const res = await createTicketPost(
        makeSameOriginPost("https://mrtg.passnet.id/api/tickets", {
          ...validPayload,
          customerId: "cust_spoofed",
        })
      );

      expect(res.status).toBe(201);
      expect(mockCreateCustomerTicket).toHaveBeenCalledWith({
        customerId: "cust_1",
        circuitId: "cir_1",
        category: "LINK_DOWN",
        priority: "URGENT",
        subject: validPayload.subject,
        description: validPayload.description,
        picContact: validPayload.picContact,
      });

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.ticketCode).toBe("TKT-0042");
      expect(body.data.customerId).toBe("cust_1");
    });
  });

  describe("GET /api/tickets/[id]", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Silakan masuk terlebih dahulu.",
      });

      const res = await ticketDetailGet(
        new Request("https://mrtg.passnet.id/api/tickets/tkt_1"),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(res.status).toBe(401);
      expect((await res.json()).error.code).toBe("UNAUTHORIZED");
      expect(mockGetCustomerTicketDetail).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with an Admin session", async () => {
      mockRequireCustomerSession.mockResolvedValueOnce({
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Akses ditolak. Khusus akun pelanggan.",
      });

      const res = await ticketDetailGet(
        new Request("https://mrtg.passnet.id/api/tickets/tkt_1"),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockGetCustomerTicketDetail).not.toHaveBeenCalled();
    });

    it("returns 200 with ticket detail for the owning customer", async () => {
      const detail = makeTicket({ id: "tkt_1", ticketCode: "TKT-0001" });
      mockRequireCustomerSession.mockResolvedValueOnce(makeCustomerAuth());
      mockGetCustomerTicketDetail.mockResolvedValueOnce(detail);

      const res = await ticketDetailGet(
        new Request("https://mrtg.passnet.id/api/tickets/tkt_1"),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(res.status).toBe(200);
      expect(mockGetCustomerTicketDetail).toHaveBeenCalledWith("cust_1", "tkt_1");

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.id).toBe("tkt_1");
      expect(body.data.ticketCode).toBe("TKT-0001");
    });

    it("enforces anti-IDOR and returns 404 TICKET_NOT_FOUND for foreign or missing ticket ID", async () => {
      mockRequireCustomerSession.mockResolvedValue(makeCustomerAuth());

      mockGetCustomerTicketDetail.mockRejectedValueOnce(
        new Error("TICKET_NOT_FOUND")
      );
      const thrownRes = await ticketDetailGet(
        new Request("https://mrtg.passnet.id/api/tickets/tkt_foreign"),
        { params: Promise.resolve({ id: "tkt_foreign" }) }
      );
      expect(thrownRes.status).toBe(404);
      expect((await thrownRes.json()).error.code).toBe("TICKET_NOT_FOUND");
      expect(mockGetCustomerTicketDetail).toHaveBeenCalledWith(
        "cust_1",
        "tkt_foreign"
      );

      mockGetCustomerTicketDetail.mockResolvedValueOnce(null);
      const nullRes = await ticketDetailGet(
        new Request("https://mrtg.passnet.id/api/tickets/tkt_missing"),
        { params: Promise.resolve({ id: "tkt_missing" }) }
      );
      expect(nullRes.status).toBe(404);
      expect((await nullRes.json()).error.code).toBe("TICKET_NOT_FOUND");
    });
  });
});
