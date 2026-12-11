import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRequireAdminSession,
  mockListAdminTickets,
  mockUpdateAdminTicketStatus,
  mockAddAdminTicketReply,
} = vi.hoisted(() => ({
  mockRequireAdminSession: vi.fn(),
  mockListAdminTickets: vi.fn(),
  mockUpdateAdminTicketStatus: vi.fn(),
  mockAddAdminTicketReply: vi.fn(),
}));

vi.mock("@/services/auth/session", async () => {
  const actual = await vi.importActual<typeof import("@/services/auth/session")>(
    "@/services/auth/session"
  );
  return {
    ...actual,
    requireAdminSession: mockRequireAdminSession,
  };
});

vi.mock("@/services/tickets/service", () => ({
  listAdminTickets: mockListAdminTickets,
  updateAdminTicketStatus: mockUpdateAdminTicketStatus,
  addAdminTicketReply: mockAddAdminTicketReply,
}));

import { GET as adminTicketsGet } from "@/app/api/admin/tickets/route";
import { PATCH as adminTicketStatusPatch } from "@/app/api/admin/tickets/[id]/route";
import { POST as adminTicketReplyPost } from "@/app/api/admin/tickets/[id]/replies/route";

function makeAdminAuth(overrides: Record<string, unknown> = {}) {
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
      ...overrides,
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
    description: "Link down sejak pukul 08:00 WIB dan belum pulih.",
    picContact: "08123456789",
    resolvedAt: null,
    createdAt: new Date("2026-01-01T08:00:00Z"),
    updatedAt: new Date("2026-01-01T08:00:00Z"),
    customer: {
      id: "cust_1",
      cactiUsername: "pt-maju",
      companyName: "PT Maju",
      picName: "Budi",
      picPhone: "08123456789",
    },
    circuit: {
      id: "cir_1",
      displayAlias: "Main Office Jakarta",
      cactiRawTitle: "PT Maju - Metro Ethernet 100M",
    },
    replies: [],
    ...overrides,
  };
}

function makeSameOriginRequest(
  method: "PATCH" | "POST",
  url: string,
  body: unknown,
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
    body: rawBody !== undefined ? rawBody : JSON.stringify(body),
  });
}

describe("Admin NOC Ticket API routes", () => {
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

  describe("GET /api/admin/tickets", () => {
    it("returns 401 UNAUTHORIZED when unauthenticated", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());

      const res = await adminTicketsGet(
        new Request("https://mrtg.passnet.id/api/admin/tickets")
      );
      expect(res.status).toBe(401);
      const body = await res.json();
      expect(body).toEqual({
        ok: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Silakan masuk sebagai Admin NOC.",
        },
      });
      expect(mockListAdminTickets).not.toHaveBeenCalled();
    });

    it("returns 403 FORBIDDEN when called with a Customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(
        makeCustomerForbiddenFailure()
      );

      const res = await adminTicketsGet(
        new Request("https://mrtg.passnet.id/api/admin/tickets")
      );
      expect(res.status).toBe(403);
      const body = await res.json();
      expect(body.ok).toBe(false);
      expect(body.error.code).toBe("FORBIDDEN");
      expect(mockListAdminTickets).not.toHaveBeenCalled();
    });

    it("returns 200 with all incoming tickets when no status filter is given", async () => {
      const tickets = [makeTicket()];
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockListAdminTickets.mockResolvedValueOnce(tickets);

      const res = await adminTicketsGet(
        new Request("https://mrtg.passnet.id/api/admin/tickets")
      );
      expect(res.status).toBe(200);
      expect(mockListAdminTickets).toHaveBeenCalledWith(undefined);

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data).toHaveLength(1);
      expect(body.data[0].ticketCode).toBe("TKT-0001");
    });

    it("forwards valid status query parameter to listAdminTickets", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockListAdminTickets.mockResolvedValueOnce([
        makeTicket({ status: "IN_PROGRESS" }),
      ]);

      const res = await adminTicketsGet(
        new Request(
          "https://mrtg.passnet.id/api/admin/tickets?status=IN_PROGRESS"
        )
      );
      expect(res.status).toBe(200);
      expect(mockListAdminTickets).toHaveBeenCalledWith("IN_PROGRESS");

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data[0].status).toBe("IN_PROGRESS");
    });

    it("returns 400 INVALID_QUERY when status query parameter is invalid", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const badRes = await adminTicketsGet(
        new Request("https://mrtg.passnet.id/api/admin/tickets?status=CLOSED")
      );
      expect(badRes.status).toBe(400);
      expect((await badRes.json()).error.code).toBe("INVALID_QUERY");

      const emptyRes = await adminTicketsGet(
        new Request("https://mrtg.passnet.id/api/admin/tickets?status=")
      );
      expect(emptyRes.status).toBe(400);
      expect((await emptyRes.json()).error.code).toBe("INVALID_QUERY");
      expect(mockListAdminTickets).not.toHaveBeenCalled();
    });
  });

  describe("PATCH /api/admin/tickets/[id]", () => {
    it("rejects cross-origin PATCH with 403 FORBIDDEN before checking session", async () => {
      const req = new Request("https://mrtg.passnet.id/api/admin/tickets/tkt_1", {
        method: "PATCH",
        headers: {
          "content-type": "application/json",
          host: "mrtg.passnet.id",
          origin: "https://evil.example",
        },
        body: JSON.stringify({ status: "RESOLVED" }),
      });

      const res = await adminTicketStatusPatch(req, {
        params: Promise.resolve({ id: "tkt_1" }),
      });
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
      expect(mockUpdateAdminTicketStatus).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 when customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());
      const unauthRes = await adminTicketStatusPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1",
          { status: "IN_PROGRESS" }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(unauthRes.status).toBe(401);
      expect((await unauthRes.json()).error.code).toBe("UNAUTHORIZED");

      mockRequireAdminSession.mockResolvedValueOnce(
        makeCustomerForbiddenFailure()
      );
      const customerRes = await adminTicketStatusPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1",
          { status: "IN_PROGRESS" }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(customerRes.status).toBe(403);
      expect((await customerRes.json()).error.code).toBe("FORBIDDEN");
      expect(mockUpdateAdminTicketStatus).not.toHaveBeenCalled();
    });

    it("returns 400 VALIDATION_ERROR on malformed JSON or invalid status", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const badJsonRes = await adminTicketStatusPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1",
          null,
          "{bad-json"
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(badJsonRes.status).toBe(400);
      expect((await badJsonRes.json()).error.code).toBe("VALIDATION_ERROR");

      const badStatusRes = await adminTicketStatusPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1",
          { status: "CLOSED" }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(badStatusRes.status).toBe(400);
      expect((await badStatusRes.json()).error.code).toBe("VALIDATION_ERROR");
      expect(mockUpdateAdminTicketStatus).not.toHaveBeenCalled();
    });

    it("returns 404 TICKET_NOT_FOUND when ticket does not exist", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockUpdateAdminTicketStatus.mockRejectedValueOnce(
        new Error("TICKET_NOT_FOUND")
      );

      const res = await adminTicketStatusPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_missing",
          { status: "RESOLVED" }
        ),
        { params: Promise.resolve({ id: "tkt_missing" }) }
      );
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("TICKET_NOT_FOUND");
      expect(mockUpdateAdminTicketStatus).toHaveBeenCalledWith(
        "tkt_missing",
        "RESOLVED"
      );
    });

    it("updates ticket status to RESOLVED and returns resolvedAt populated", async () => {
      const resolvedAt = new Date("2026-01-01T10:30:00Z");
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockUpdateAdminTicketStatus.mockResolvedValueOnce(
        makeTicket({
          status: "RESOLVED",
          resolvedAt,
        })
      );

      const res = await adminTicketStatusPatch(
        makeSameOriginRequest(
          "PATCH",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1",
          { status: "RESOLVED" }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(res.status).toBe(200);
      expect(mockUpdateAdminTicketStatus).toHaveBeenCalledWith(
        "tkt_1",
        "RESOLVED"
      );

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.status).toBe("RESOLVED");
      expect(body.data.resolvedAt).toBe(resolvedAt.toISOString());
    });
  });

  describe("POST /api/admin/tickets/[id]/replies", () => {
    it("rejects cross-origin POST with 403 FORBIDDEN before checking session", async () => {
      const req = new Request(
        "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            host: "mrtg.passnet.id",
            origin: "https://evil.example",
          },
          body: JSON.stringify({ message: "Tim NOC sedang melakukan pengecekan." }),
        }
      );

      const res = await adminTicketReplyPost(req, {
        params: Promise.resolve({ id: "tkt_1" }),
      });
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("FORBIDDEN");
      expect(mockRequireAdminSession).not.toHaveBeenCalled();
      expect(mockAddAdminTicketReply).not.toHaveBeenCalled();
    });

    it("returns 401 when unauthenticated and 403 when customer session", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeUnauthFailure());
      const unauthRes = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
          { message: "Tim NOC sedang mengecek jalur Metro." }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(unauthRes.status).toBe(401);
      expect((await unauthRes.json()).error.code).toBe("UNAUTHORIZED");

      mockRequireAdminSession.mockResolvedValueOnce(
        makeCustomerForbiddenFailure()
      );
      const customerRes = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
          { message: "Tim NOC sedang mengecek jalur Metro." }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(customerRes.status).toBe(403);
      expect((await customerRes.json()).error.code).toBe("FORBIDDEN");
      expect(mockAddAdminTicketReply).not.toHaveBeenCalled();
    });

    it("returns 400 VALIDATION_ERROR for malformed JSON, empty message, or invalid nextStatus", async () => {
      mockRequireAdminSession.mockResolvedValue(makeAdminAuth());

      const badJsonRes = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
          null,
          "{bad-json"
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(badJsonRes.status).toBe(400);
      expect((await badJsonRes.json()).error.code).toBe("VALIDATION_ERROR");

      const emptyMsgRes = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
          { message: "   " }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(emptyMsgRes.status).toBe(400);
      expect((await emptyMsgRes.json()).error.code).toBe("VALIDATION_ERROR");

      const tooLongMsgRes = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
          { message: "x".repeat(2001) }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(tooLongMsgRes.status).toBe(400);
      expect((await tooLongMsgRes.json()).error.code).toBe("VALIDATION_ERROR");

      const badStatusRes = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
          { message: "Update status", nextStatus: "INVALID" }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );
      expect(badStatusRes.status).toBe(400);
      expect((await badStatusRes.json()).error.code).toBe("VALIDATION_ERROR");

      expect(mockAddAdminTicketReply).not.toHaveBeenCalled();
    });

    it("returns 404 TICKET_NOT_FOUND when ticket does not exist", async () => {
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockAddAdminTicketReply.mockRejectedValueOnce(
        new Error("TICKET_NOT_FOUND")
      );

      const res = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_missing/replies",
          { message: "Sedang dicek oleh tim NOC." }
        ),
        { params: Promise.resolve({ id: "tkt_missing" }) }
      );
      expect(res.status).toBe(404);
      expect((await res.json()).error.code).toBe("TICKET_NOT_FOUND");
      expect(mockAddAdminTicketReply).toHaveBeenCalledWith(
        "tkt_missing",
        "NOC Passnet",
        "Sedang dicek oleh tim NOC.",
        undefined
      );
    });

    it("creates ADMIN reply with 201 and transitions status via nextStatus", async () => {
      const resolvedAt = new Date("2026-01-01T11:00:00Z");
      mockRequireAdminSession.mockResolvedValueOnce(makeAdminAuth());
      mockAddAdminTicketReply.mockResolvedValueOnce(
        makeTicket({
          status: "RESOLVED",
          resolvedAt,
          replies: [
            {
              id: "rep_1",
              ticketId: "tkt_1",
              authorRole: "ADMIN",
              authorName: "NOC Passnet",
              message: "Sirkuit telah pulih dan trafik normal kembali.",
              createdAt: new Date("2026-01-01T11:00:00Z"),
            },
          ],
        })
      );

      const res = await adminTicketReplyPost(
        makeSameOriginRequest(
          "POST",
          "https://mrtg.passnet.id/api/admin/tickets/tkt_1/replies",
          {
            message: "  Sirkuit telah pulih dan trafik normal kembali.  ",
            nextStatus: "RESOLVED",
          }
        ),
        { params: Promise.resolve({ id: "tkt_1" }) }
      );

      expect(res.status).toBe(201);
      expect(mockAddAdminTicketReply).toHaveBeenCalledWith(
        "tkt_1",
        "NOC Passnet",
        "Sirkuit telah pulih dan trafik normal kembali.",
        "RESOLVED"
      );

      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.data.status).toBe("RESOLVED");
      expect(body.data.resolvedAt).toBe(resolvedAt.toISOString());
      expect(body.data.replies).toHaveLength(1);
      expect(body.data.replies[0]).toMatchObject({
        authorRole: "ADMIN",
        authorName: "NOC Passnet",
        message: "Sirkuit telah pulih dan trafik normal kembali.",
      });
    });
  });
});
