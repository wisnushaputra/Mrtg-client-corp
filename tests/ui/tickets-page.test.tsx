import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { TicketsWorkbench } from "@/components/tickets/TicketsWorkbench";
import TicketsPage from "@/app/tickets/page";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});

const requireCustomerSessionMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
    replace: vi.fn(),
  }),
  usePathname: () => "/tickets",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => redirectMock(url),
}));

vi.mock("@/services/auth/session", () => ({
  requireCustomerSession: () => requireCustomerSessionMock(),
}));

const MOCK_CIRCUITS = [
  {
    id: "cir-1",
    customerId: "cust-1",
    cactiGraphId: 101,
    cactiRawTitle: "Core-BDG-Transit-01",
    displayAlias: "Main Fiber 1Gbps",
    description: "Link utama gedung A",
    source: "SYNCED" as const,
    targetSlaPercent: 99.5,
    isActive: true,
    threshold: {
      currentState: "UP" as const,
      minTrafficBps: 0,
      minDownSeconds: 300,
    },
  },
  {
    id: "cir-2",
    customerId: "cust-1",
    cactiGraphId: 202,
    cactiRawTitle: "Backup-IX-02",
    displayAlias: null,
    description: "Link cadangan IIX",
    source: "SYNCED" as const,
    targetSlaPercent: 99.5,
    isActive: true,
    threshold: {
      currentState: "DOWN" as const,
      minTrafficBps: 0,
      minDownSeconds: 300,
    },
  },
];

const MOCK_TICKETS = [
  {
    id: "tkt-1",
    ticketCode: "TKT-0001",
    customerId: "cust-1",
    circuitId: "cir-2",
    category: "LINK_DOWN" as const,
    priority: "URGENT" as const,
    status: "OPEN" as const,
    subject: "Link Backup-IX-02 putus sejak pagi",
    description: "Koneksi tidak ada traffic sejak pukul 07:30 WIB.",
    picContact: "081234567890",
    createdAt: "2026-12-11T00:30:00.000Z",
    updatedAt: "2026-12-11T00:30:00.000Z",
    resolvedAt: null,
    circuit: {
      id: "cir-2",
      cactiGraphId: 202,
      cactiRawTitle: "Backup-IX-02",
      displayAlias: null,
    },
    replies: [],
  },
  {
    id: "tkt-2",
    ticketCode: "TKT-0002",
    customerId: "cust-1",
    circuitId: "cir-1",
    category: "PACKET_LOSS" as const,
    priority: "NORMAL" as const,
    status: "IN_PROGRESS" as const,
    subject: "Packet loss tinggi ke arah IIX",
    description: "Ping ke gateway mengalami RTO 15 persen secara berkala.",
    picContact: "081299887766",
    createdAt: "2026-12-10T03:00:00.000Z",
    updatedAt: "2026-12-10T04:15:00.000Z",
    resolvedAt: null,
    circuit: {
      id: "cir-1",
      cactiGraphId: 101,
      cactiRawTitle: "Core-BDG-Transit-01",
      displayAlias: "Main Fiber 1Gbps",
    },
    replies: [
      {
        id: "rep-1",
        ticketId: "tkt-2",
        authorRole: "ADMIN" as const,
        authorName: "NOC Hendra",
        message: "Tim NOC sedang memeriksa redaman optik pada OLT Bandung.",
        createdAt: "2026-12-10T04:15:00.000Z",
      },
    ],
  },
  {
    id: "tkt-3",
    ticketCode: "TKT-0003",
    customerId: "cust-1",
    circuitId: "cir-1",
    category: "GRAPH_ISSUE" as const,
    priority: "NORMAL" as const,
    status: "RESOLVED" as const,
    subject: "Grafik MRTG sempat kosong 30 menit",
    description: "Tampilan grafik tidak muncul di portal pada siang hari.",
    picContact: "081234567890",
    createdAt: "2026-12-09T05:00:00.000Z",
    updatedAt: "2026-12-09T06:00:00.000Z",
    resolvedAt: "2026-12-09T06:00:00.000Z",
    circuit: {
      id: "cir-1",
      cactiGraphId: 101,
      cactiRawTitle: "Core-BDG-Transit-01",
      displayAlias: "Main Fiber 1Gbps",
    },
    replies: [
      {
        id: "rep-2",
        ticketId: "tkt-3",
        authorRole: "ADMIN" as const,
        authorName: "NOC Rina",
        message: "Poller Cacti sudah normal kembali dan grafik terisi penuh.",
        createdAt: "2026-12-09T06:00:00.000Z",
      },
    ],
  },
];

function createFetchMock(options?: {
  circuits?: typeof MOCK_CIRCUITS;
  tickets?: typeof MOCK_TICKETS;
  ticketsStatus?: number;
  circuitsStatus?: number;
  createStatus?: number;
  createDelayMs?: number;
}) {
  const circuits = options?.circuits ?? MOCK_CIRCUITS;
  const tickets = options?.tickets ?? MOCK_TICKETS;

  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";

    if (url.startsWith("/api/circuits")) {
      if (options?.circuitsStatus && options.circuitsStatus >= 400) {
        return {
          ok: false,
          status: options.circuitsStatus,
          json: async () => ({
            ok: false,
            error: {
              code: options.circuitsStatus === 401 ? "UNAUTHORIZED" : "INTERNAL_ERROR",
              message:
                options.circuitsStatus === 401
                  ? "Silakan masuk terlebih dahulu."
                  : "Gagal memuat daftar circuit.",
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: circuits }),
      };
    }

    if (url.startsWith("/api/tickets") && method === "POST") {
      if (options?.createDelayMs) {
        await new Promise((resolve) => setTimeout(resolve, options.createDelayMs));
      }
      if (options?.createStatus && options.createStatus >= 400) {
        return {
          ok: false,
          status: options.createStatus,
          json: async () => ({
            ok: false,
            error: {
              code: options.createStatus === 401 ? "UNAUTHORIZED" : "VALIDATION_ERROR",
              message:
                options.createStatus === 401
                  ? "Silakan masuk terlebih dahulu."
                  : "Gagal mengirim tiket ke NOC.",
            },
          }),
        };
      }

      const rawBody = typeof init?.body === "string" ? JSON.parse(init.body) : {};
      const matchedCircuit = circuits.find((c) => c.id === rawBody.circuitId) ?? null;

      return {
        ok: true,
        status: 201,
        json: async () => ({
          ok: true,
          data: {
            id: "tkt-new",
            ticketCode: "TKT-0004",
            customerId: "cust-1",
            circuitId: rawBody.circuitId ?? null,
            category: rawBody.category,
            priority: rawBody.priority,
            status: "OPEN",
            subject: rawBody.subject,
            description: rawBody.description,
            picContact: rawBody.picContact,
            createdAt: "2026-12-11T05:30:00.000Z",
            updatedAt: "2026-12-11T05:30:00.000Z",
            resolvedAt: null,
            circuit: matchedCircuit
              ? {
                  id: matchedCircuit.id,
                  cactiGraphId: matchedCircuit.cactiGraphId,
                  cactiRawTitle: matchedCircuit.cactiRawTitle,
                  displayAlias: matchedCircuit.displayAlias,
                }
              : null,
            replies: [],
          },
        }),
      };
    }

    if (url.startsWith("/api/tickets") && method === "GET") {
      if (options?.ticketsStatus && options.ticketsStatus >= 400) {
        return {
          ok: false,
          status: options.ticketsStatus,
          json: async () => ({
            ok: false,
            error: {
              code: options.ticketsStatus === 401 ? "UNAUTHORIZED" : "INTERNAL_ERROR",
              message:
                options.ticketsStatus === 401
                  ? "Silakan masuk terlebih dahulu."
                  : "Gagal memuat daftar tiket kendala.",
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: tickets }),
      };
    }

    return {
      ok: false,
      status: 404,
      json: async () => ({
        ok: false,
        error: { code: "NOT_FOUND", message: "Not found" },
      }),
    };
  });
}

describe("Task 16: Customer Tickets UI", () => {
  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    redirectMock.mockClear();
    requireCustomerSessionMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders ticket list with status pills and inline NOC reply callout", async () => {
    vi.stubGlobal("fetch", createFetchMock());

    render(<TicketsWorkbench />);

    expect(
      await screen.findByText("#TKT-0001")
    ).toBeInTheDocument();
    expect(screen.getByText("#TKT-0002")).toBeInTheDocument();
    expect(screen.getByText("#TKT-0003")).toBeInTheDocument();

    expect(
      screen.getByText(/Link Backup-IX-02 putus sejak pagi/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Packet loss tinggi ke arah IIX/i)
    ).toBeInTheDocument();

    expect(screen.getAllByText("Balasan NOC Passnet").length).toBeGreaterThan(0);
    expect(
      screen.getByText(/Tim NOC sedang memeriksa redaman optik pada OLT Bandung\./i)
    ).toBeInTheDocument();
    expect(screen.getByText(/NOC Hendra/i)).toBeInTheDocument();
  });

  it("filters visible tickets accurately when clicking status filter tabs", async () => {
    vi.stubGlobal("fetch", createFetchMock());

    render(<TicketsWorkbench />);

    await screen.findByText("#TKT-0001");

    const filterGroup = screen.getByRole("tablist", {
      name: /Filter Status Tiket/i,
    });
    const tabSemua = within(filterGroup).getByRole("tab", { name: /Semua/i });
    const tabTerbuka = within(filterGroup).getByRole("tab", { name: /Terbuka/i });
    const tabDiproses = within(filterGroup).getByRole("tab", { name: /Diproses/i });
    const tabSelesai = within(filterGroup).getByRole("tab", { name: /Selesai/i });

    expect(tabSemua.className).toContain("min-h-11");
    expect(tabTerbuka.className).toContain("min-h-11");
    expect(tabDiproses.className).toContain("min-h-11");
    expect(tabSelesai.className).toContain("min-h-11");

    fireEvent.click(tabTerbuka);
    expect(screen.getByText("#TKT-0001")).toBeInTheDocument();
    expect(screen.queryByText("#TKT-0002")).not.toBeInTheDocument();
    expect(screen.queryByText("#TKT-0003")).not.toBeInTheDocument();

    fireEvent.click(tabDiproses);
    expect(screen.queryByText("#TKT-0001")).not.toBeInTheDocument();
    expect(screen.getByText("#TKT-0002")).toBeInTheDocument();
    expect(screen.queryByText("#TKT-0003")).not.toBeInTheDocument();

    fireEvent.click(tabSelesai);
    expect(screen.queryByText("#TKT-0001")).not.toBeInTheDocument();
    expect(screen.queryByText("#TKT-0002")).not.toBeInTheDocument();
    expect(screen.getByText("#TKT-0003")).toBeInTheDocument();

    fireEvent.click(tabSemua);
    expect(screen.getByText("#TKT-0001")).toBeInTheDocument();
    expect(screen.getByText("#TKT-0002")).toBeInTheDocument();
    expect(screen.getByText("#TKT-0003")).toBeInTheDocument();
  });

  it("preselects matching circuit option when initialCircuitId is passed", async () => {
    vi.stubGlobal("fetch", createFetchMock());

    render(<TicketsWorkbench initialCircuitId="cir-2" />);

    const circuitSelect = (await screen.findByLabelText(
      /Link \/ Circuit Terkait/i
    )) as HTMLSelectElement;

    await waitFor(() => {
      expect(circuitSelect.value).toBe("cir-2");
    });
  });

  it("validates form before submit, posts to /api/tickets, clears form, and prepends new ticket on 201", async () => {
    const fetchMock = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    render(<TicketsWorkbench initialCircuitId="cir-1" />);

    await screen.findByText("#TKT-0001");

    const submitBtn = screen.getByRole("button", {
      name: /Kirim Tiket ke NOC Passnet/i,
    });
    expect(submitBtn.className).toContain("min-h-11");

    // Submit invalid empty form -> shows alert and does not call POST /api/tickets
    fireEvent.click(submitBtn);

    const validationAlert = await screen.findByRole("alert");
    expect(validationAlert).toHaveTextContent(/minimal/i);
    expect(
      fetchMock.mock.calls.filter(
        ([u, init]) =>
          String(u).startsWith("/api/tickets") && init?.method === "POST"
      )
    ).toHaveLength(0);

    // Fill valid fields
    const urgentBtn = screen.getByRole("button", { name: /Mendesak \(Down\)/i });
    const normalBtn = screen.getByRole("button", { name: /^Normal$/i });
    expect(urgentBtn.className).toContain("min-h-11");
    expect(normalBtn.className).toContain("min-h-11");
    fireEvent.click(urgentBtn);

    fireEvent.change(screen.getByLabelText(/Kategori Kendala/i), {
      target: { value: "LINK_DOWN" },
    });
    fireEvent.change(screen.getByLabelText(/Judul Singkat Kendala/i), {
      target: { value: "Circuit utama down mendadak" },
    });
    fireEvent.change(screen.getByLabelText(/Nomor PIC/i), {
      target: { value: "081234567890" },
    });
    fireEvent.change(screen.getByLabelText(/Detail Kendala/i), {
      target: {
        value: "Indikator LOS menyala merah pada perangkat ONT gedung utama.",
      },
    });

    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("#TKT-0004")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Circuit utama down mendadak/i)
    ).toBeInTheDocument();

    // Verify POST payload
    const postCall = fetchMock.mock.calls.find(
      ([u, init]) =>
        String(u).startsWith("/api/tickets") && init?.method === "POST"
    );
    expect(postCall).toBeDefined();
    const sentBody = JSON.parse(String(postCall?.[1]?.body));
    expect(sentBody).toEqual({
      circuitId: "cir-1",
      category: "LINK_DOWN",
      priority: "URGENT",
      subject: "Circuit utama down mendadak",
      picContact: "081234567890",
      description: "Indikator LOS menyala merah pada perangkat ONT gedung utama.",
    });

    // Verify form cleared after 201
    expect(
      (screen.getByLabelText(/Judul Singkat Kendala/i) as HTMLInputElement).value
    ).toBe("");
    expect(
      (screen.getByLabelText(/Nomor PIC/i) as HTMLInputElement).value
    ).toBe("");
    expect(
      (screen.getByLabelText(/Detail Kendala/i) as HTMLTextAreaElement).value
    ).toBe("");

    // Verify newly prepended ticket appears before TKT-0001
    const ticketCodes = screen
      .getAllByText(/^#TKT-\d+$/)
      .map((el) => el.textContent);
    expect(ticketCodes[0]).toBe("#TKT-0004");
    expect(ticketCodes[1]).toBe("#TKT-0001");
  });

  it("renders empty state Belum ada tiket kendala when customer has no tickets", async () => {
    vi.stubGlobal("fetch", createFetchMock({ tickets: [] }));

    render(<TicketsWorkbench />);

    expect(
      await screen.findByText(/Belum ada tiket kendala/i)
    ).toBeInTheDocument();
  });

  it("renders Gagal Muat with retry button and recovers on click", async () => {
    let attempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/circuits")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, data: MOCK_CIRCUITS }),
          };
        }
        if (url.startsWith("/api/tickets")) {
          attempts += 1;
          if (attempts === 1) {
            return {
              ok: false,
              status: 500,
              json: async () => ({
                ok: false,
                error: {
                  code: "INTERNAL_ERROR",
                  message: "Gagal memuat daftar tiket dari server.",
                },
              }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, data: MOCK_TICKETS }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    render(<TicketsWorkbench />);

    await waitFor(() => {
      expect(screen.getByText(/Gagal Muat/i)).toBeInTheDocument();
    });

    const retryBtn = screen.getByRole("button", { name: /Muat Ulang/i });
    expect(retryBtn.className).toContain("min-h-11");
    fireEvent.click(retryBtn);

    expect(await screen.findByText("#TKT-0001")).toBeInTheDocument();
    expect(attempts).toBe(2);
  });

  it("renders session expired prompt linking to /login on 401 response", async () => {
    vi.stubGlobal("fetch", createFetchMock({ ticketsStatus: 401 }));

    render(<TicketsWorkbench />);

    const reloginLink = await screen.findByRole("link", {
      name: /Masuk Kembali/i,
    });
    expect(reloginLink).toHaveAttribute("href", "/login");
    expect(reloginLink.className).toContain("min-h-11");
  });

  it("disables submit while in-flight, preserves inputs on server error, and shows new ticket even from Selesai tab", async () => {
    vi.stubGlobal("fetch", createFetchMock({ createStatus: 500 }));

    render(<TicketsWorkbench />);
    await screen.findByText("#TKT-0001");

    fireEvent.change(screen.getByLabelText(/Judul Singkat Kendala/i), {
      target: { value: "Circuit utama lambat sekali" },
    });
    fireEvent.change(screen.getByLabelText(/Nomor PIC/i), {
      target: { value: "081234567890" },
    });
    fireEvent.change(screen.getByLabelText(/Detail Kendala/i), {
      target: { value: "Speed download turun drastis sejak pukul 09:00 WIB." },
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Kirim Tiket ke NOC Passnet/i })
    );

    const errorAlert = await screen.findByRole("alert");
    expect(errorAlert).toHaveTextContent(/Gagal mengirim tiket ke NOC/i);
    expect(
      (screen.getByLabelText(/Judul Singkat Kendala/i) as HTMLInputElement).value
    ).toBe("Circuit utama lambat sekali");

    cleanup();
    vi.stubGlobal("fetch", createFetchMock({ createDelayMs: 60 }));
    render(<TicketsWorkbench />);
    await screen.findByText("#TKT-0001");

    const filterGroup = screen.getByRole("tablist", {
      name: /Filter Status Tiket/i,
    });
    fireEvent.click(within(filterGroup).getByRole("tab", { name: /Selesai/i }));
    expect(screen.queryByText("#TKT-0001")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Judul Singkat Kendala/i), {
      target: { value: "Circuit utama lambat sekali" },
    });
    fireEvent.change(screen.getByLabelText(/Nomor PIC/i), {
      target: { value: "081234567890" },
    });
    fireEvent.change(screen.getByLabelText(/Detail Kendala/i), {
      target: { value: "Speed download turun drastis sejak pukul 09:00 WIB." },
    });

    const submitBtn = screen.getByRole("button", {
      name: /Kirim Tiket ke NOC Passnet/i,
    });
    fireEvent.click(submitBtn);

    expect(submitBtn).toBeDisabled();
    expect(submitBtn).toHaveTextContent(/Mengirim Tiket/i);

    await waitFor(() => {
      expect(screen.getByText("#TKT-0004")).toBeInTheDocument();
    });
  });

  it("handles server page auth redirect and async searchParams circuitId prefill", async () => {
    requireCustomerSessionMock.mockResolvedValue({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Silakan masuk terlebih dahulu.",
    });

    await expect(
      TicketsPage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow("NEXT_REDIRECT:/login");

    requireCustomerSessionMock.mockResolvedValue({
      ok: true,
      session: {
        id: "sess-1",
        role: "CUSTOMER",
        customerId: "cust-1",
        cactiCookie: "cacti=abc",
        expiresAt: new Date(Date.now() + 60_000),
        customer: {
          id: "cust-1",
          cactiUsername: "maju_cacti",
          companyName: "PT Maju Nusantara",
          picName: "Budi",
          picPhone: "08123",
          isActive: true,
        },
      },
    });

    vi.stubGlobal("fetch", createFetchMock());
    const pageElement = await TicketsPage({
      searchParams: Promise.resolve({ circuitId: "cir-2" }),
    });
    render(pageElement);

    expect(screen.getByText(/PT Maju Nusantara/)).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /Tiket Kendala & Dukungan NOC/i })
    ).toBeInTheDocument();

    const circuitSelect = (await screen.findByLabelText(
      /Link \/ Circuit Terkait/i
    )) as HTMLSelectElement;
    await waitFor(() => {
      expect(circuitSelect.value).toBe("cir-2");
    });
  });
});
