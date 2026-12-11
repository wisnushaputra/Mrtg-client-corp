import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { ActiveAlertsPanel } from "@/components/admin/ActiveAlertsPanel";
import { CustomerTable } from "@/components/admin/CustomerTable";
import { CircuitInspectorRail } from "@/components/admin/CircuitInspectorRail";
import { AdminSlaPanel } from "@/components/admin/AdminSlaPanel";
import { AdminTicketQueue } from "@/components/admin/AdminTicketQueue";
import { AdminWorkbench } from "@/components/admin/AdminWorkbench";
import { getCurrentWibMonth } from "@/components/admin/types";
import AdminPage from "@/app/admin/page";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const replaceMock = vi.fn();
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});

const requireAdminSessionMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
    replace: replaceMock,
  }),
  usePathname: () => "/admin",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => redirectMock(url),
}));

vi.mock("@/services/auth/session", () => ({
  requireAdminSession: () => requireAdminSessionMock(),
}));

const CURRENT_WIB_MONTH = getCurrentWibMonth();

const MOCK_CUSTOMERS = [
  {
    id: "cust-1",
    cactiUsername: "pt-maju",
    companyName: "PT Maju Jaya",
    picName: "Budi Santoso",
    picPhone: "081234567890",
    isActive: true,
    lastSyncedAt: "2026-12-11T04:00:00.000Z",
    _count: { circuits: 2, tickets: 1 },
    circuits: [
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
          id: "thr-1",
          circuitId: "cir-1",
          enabled: true,
          minTrafficBps: 0,
          minDownSeconds: 300,
          maxTrafficBps: null,
          currentState: "UP" as const,
          downSince: null,
          lastSampleAt: "2026-12-11T05:00:00.000Z",
          lastInboundBps: 50000000,
          lastOutboundBps: 20000000,
          lastCheckedAt: "2026-12-11T05:01:00.000Z",
          updatedAt: "2026-12-11T05:01:00.000Z",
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
          id: "thr-2",
          circuitId: "cir-2",
          enabled: true,
          minTrafficBps: 0,
          minDownSeconds: 300,
          maxTrafficBps: null,
          currentState: "DOWN" as const,
          downSince: "2026-12-11T04:30:00.000Z",
          lastSampleAt: "2026-12-11T05:00:00.000Z",
          lastInboundBps: 0,
          lastOutboundBps: 0,
          lastCheckedAt: "2026-12-11T05:01:00.000Z",
          updatedAt: "2026-12-11T05:01:00.000Z",
        },
      },
    ],
  },
  {
    id: "cust-2",
    cactiUsername: "cv-prima",
    companyName: "CV Prima Net",
    picName: "Siti Aminah",
    picPhone: "081298765432",
    isActive: true,
    lastSyncedAt: "2026-12-11T04:10:00.000Z",
    _count: { circuits: 1, tickets: 0 },
    circuits: [
      {
        id: "cir-3",
        customerId: "cust-2",
        cactiGraphId: 303,
        cactiRawTitle: "Prima-Metro-01",
        displayAlias: "Metro Prima 500M",
        description: "Metro Ethernet Antapani",
        source: "MANUAL_OVERRIDE" as const,
        targetSlaPercent: 99.8,
        isActive: true,
        threshold: {
          id: "thr-3",
          circuitId: "cir-3",
          enabled: true,
          minTrafficBps: 1000,
          minDownSeconds: 300,
          maxTrafficBps: null,
          currentState: "UP" as const,
          downSince: null,
          lastSampleAt: "2026-12-11T05:00:00.000Z",
          lastInboundBps: 12000000,
          lastOutboundBps: 8000000,
          lastCheckedAt: "2026-12-11T05:01:00.000Z",
          updatedAt: "2026-12-11T05:01:00.000Z",
        },
      },
    ],
  },
];

const MOCK_ALERTS = [
  {
    id: "alt-1",
    circuitId: "cir-2",
    customerId: "cust-1",
    alertType: "LINK_DOWN" as const,
    status: "ACTIVE" as const,
    startedAt: "2026-12-11T04:30:00.000Z",
    triggeredAt: "2026-12-11T04:36:00.000Z",
    resolvedAt: null,
    message: "Traffic 0 bps selama lebih dari 5 menit",
    excludedFromSla: false,
    slaExclusionReason: null,
    circuit: {
      id: "cir-2",
      customerId: "cust-1",
      cactiGraphId: 202,
      cactiRawTitle: "Backup-IX-02",
      displayAlias: null,
      displayName: "Backup-IX-02",
      description: "Link cadangan IIX",
      targetSlaPercent: 99.5,
      isActive: true,
    },
    customer: {
      id: "cust-1",
      cactiUsername: "pt-maju",
      companyName: "PT Maju Jaya",
      picName: "Budi Santoso",
      picPhone: "081234567890",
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
    subject: "Link Backup-IX-02 putus total",
    description: "Traffic drop ke 0 bps sejak 11:30 WIB.",
    picContact: "081234567890",
    createdAt: "2026-12-11T04:40:00.000Z",
    updatedAt: "2026-12-11T04:40:00.000Z",
    resolvedAt: null,
    customer: {
      id: "cust-1",
      cactiUsername: "pt-maju",
      companyName: "PT Maju Jaya",
      picName: "Budi Santoso",
      picPhone: "081234567890",
    },
    circuit: {
      id: "cir-2",
      cactiGraphId: 202,
      cactiRawTitle: "Backup-IX-02",
      displayAlias: null,
    },
    replies: [],
  },
];

const INITIAL_SLA_REPORTS = [
  {
    month: CURRENT_WIB_MONTH,
    windowStart: "2026-11-30T17:00:00.000Z",
    windowEnd: "2026-12-11T05:00:00.000Z",
    totalWindowSeconds: 907200,
    circuitId: "cir-2",
    customerId: "cust-1",
    customerName: "PT Maju Jaya",
    label: "Backup-IX-02",
    cactiGraphId: 202,
    targetSlaPercent: 99.5,
    hasData: true,
    slaPercent: 99.33,
    meetsTarget: false,
    totalDowntimeSeconds: 600,
    totalDowntimeMinutes: 10,
    excludedMinutes: 0,
    incidents: [
      {
        id: "alt-1",
        source: "ALERT" as const,
        kind: "LINK_DOWN" as const,
        countsTowardSla: true,
        excludedFromSla: false,
        startedAt: "2026-12-11T04:30:00.000Z",
        endedAt: "2026-12-11T04:40:00.000Z",
        originalStartedAt: "2026-12-11T04:30:00.000Z",
        originalEndedAt: null,
        durationSeconds: 600,
        durationMinutes: 10,
        message: "Traffic 0 bps selama lebih dari 5 menit",
        exclusionReason: null,
      },
    ],
  },
];

describe("Admin NOC Workbench & SLA UI (/admin)", () => {
  const originalFetch = globalThis.fetch;
  const originalPrint = window.print;

  beforeEach(() => {
    vi.clearAllMocks();
    window.print = vi.fn();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    window.print = originalPrint;
  });

  it("displays active LINK_DOWN alert, triggers POST /api/admin/alerts/check-now, and checks GET /api/admin/cacti/health", async () => {
    const onRefreshAlerts = vi.fn();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/alerts/check-now" && init?.method === "POST") {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              checked: 3,
              openedAlerts: 1,
              resolvedAlerts: 0,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url === "/api/admin/cacti/health") {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              reachable: true,
              statusCode: 200,
              latencyMs: 42,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: false, error: { code: "NOT_FOUND", message: "Not found" } }), { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(
      <ActiveAlertsPanel
        alerts={MOCK_ALERTS}
        loading={false}
        errorMessage={null}
        onRefreshAlerts={onRefreshAlerts}
        onSessionExpired={vi.fn()}
      />
    );

    expect(screen.getByText(/PT Maju Jaya/i)).toBeInTheDocument();
    expect(screen.getByText(/Backup-IX-02/i)).toBeInTheDocument();
    expect(screen.getByText(/Traffic 0 bps selama lebih dari 5 menit/i)).toBeInTheDocument();

    const checkNowBtn = screen.getByRole("button", { name: /Cek Sekarang/i });
    fireEvent.click(checkNowBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/alerts/check-now",
        expect.objectContaining({ method: "POST" })
      );
    });

    await waitFor(() => {
      expect(screen.getByText(/3 circuit dicek/i)).toBeInTheDocument();
    });
    expect(onRefreshAlerts).toHaveBeenCalledTimes(1);

    const healthBtn = screen.getByRole("button", { name: /Cek Koneksi Cacti/i });
    fireEvent.click(healthBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/admin/cacti/health", expect.anything());
    });
    await waitFor(() => {
      expect(screen.getByText(/Terhubung/i)).toBeInTheDocument();
      expect(screen.getByText(/42 ms/i)).toBeInTheDocument();
    });

    const htmlWithoutSvgNs = container.innerHTML.replaceAll(
      'xmlns="http://www.w3.org/2000/svg"',
      ""
    );
    expect(htmlWithoutSvgNs).not.toContain("http://");
    expect(container.innerHTML).not.toContain("\u2014");
  });

  it("updates CircuitInspectorRail when customer is selected, saves alias/targetSlaPercent, and saves threshold (300s)", async () => {
    const onRefreshData = vi.fn();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/circuits/cir-1" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              ...MOCK_CUSTOMERS[0].circuits[0],
              ...body,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (url === "/api/admin/circuits/cir-1/threshold" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              ...MOCK_CUSTOMERS[0].circuits[0].threshold,
              ...body,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    let selectedId: string | null = "cust-1";
    const { rerender } = render(
      <div>
        <CustomerTable
          customers={MOCK_CUSTOMERS}
          selectedCustomerId={selectedId}
          searchQuery=""
          loading={false}
          errorMessage={null}
          onSearchChange={vi.fn()}
          onSelectCustomer={(id) => {
            selectedId = id;
          }}
          onCustomerUpdated={vi.fn()}
          onRetry={vi.fn()}
          onSessionExpired={vi.fn()}
        />
        <CircuitInspectorRail
          customer={MOCK_CUSTOMERS[0]}
          onRefreshData={onRefreshData}
          onSessionExpired={vi.fn()}
        />
      </div>
    );

    // Selecting second customer updates inspector rail when rerendered with customer 2
    const selectButtons = screen.getAllByRole("button", { name: /Kelola Circuit/i });
    fireEvent.click(selectButtons[1]);
    expect(selectedId).toBe("cust-2");

    rerender(
      <div>
        <CustomerTable
          customers={MOCK_CUSTOMERS}
          selectedCustomerId={selectedId}
          searchQuery=""
          loading={false}
          errorMessage={null}
          onSearchChange={vi.fn()}
          onSelectCustomer={vi.fn()}
          onCustomerUpdated={vi.fn()}
          onRetry={vi.fn()}
          onSessionExpired={vi.fn()}
        />
        <CircuitInspectorRail
          customer={MOCK_CUSTOMERS[1]}
          onRefreshData={onRefreshData}
          onSessionExpired={vi.fn()}
        />
      </div>
    );

    expect(screen.getByText(/Metro Prima 500M/i)).toBeInTheDocument();

    // Switch back to customer 1 to test circuit & threshold PATCH
    rerender(
      <CircuitInspectorRail
        customer={MOCK_CUSTOMERS[0]}
        onRefreshData={onRefreshData}
        onSessionExpired={vi.fn()}
      />
    );

    const cir1Card = screen.getByTestId("inspector-circuit-cir-1");
    const aliasInput = within(cir1Card).getByLabelText(/Alias Tampilan/i);
    const slaTargetInput = within(cir1Card).getByLabelText(/Target SLA/i);

    fireEvent.change(aliasInput, { target: { value: "Main Dedicated 2Gbps" } });
    fireEvent.change(slaTargetInput, { target: { value: "99.9" } });
    fireEvent.click(within(cir1Card).getByRole("button", { name: /Simpan Circuit/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/circuits/cir-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            displayAlias: "Main Dedicated 2Gbps",
            description: "Link utama gedung A",
            targetSlaPercent: 99.9,
          }),
        })
      );
    });

    const minTrafficInput = within(cir1Card).getByLabelText(/Traffic Minimum/i);
    const minDownInput = within(cir1Card).getByLabelText(/Durasi Down Minimum/i);
    expect((minDownInput as HTMLInputElement).value).toBe("300");

    fireEvent.change(minTrafficInput, { target: { value: "5000" } });
    fireEvent.change(minDownInput, { target: { value: "300" } });
    fireEvent.click(within(cir1Card).getByRole("button", { name: /Simpan Threshold/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/circuits/cir-1/threshold",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            enabled: true,
            minTrafficBps: 5000,
            minDownSeconds: 300,
            maxTrafficBps: null,
          }),
        })
      );
    });
  });

  it("renders AdminSlaPanel with SlaSummaryTable (showCustomerColumn), toggles excludedFromSla, and creates manual SLA event", async () => {
    let excluded = false;
    let manualAdded = false;

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();

      if (url.startsWith("/api/admin/sla?")) {
        const incidents = [
          {
            ...INITIAL_SLA_REPORTS[0].incidents[0],
            countsTowardSla: !excluded,
            excludedFromSla: excluded,
            exclusionReason: excluded ? "False positive BGP flap" : null,
          },
          ...(manualAdded
            ? [
                {
                  id: "man-1",
                  source: "MANUAL" as const,
                  kind: "MAINTENANCE" as const,
                  countsTowardSla: false,
                  excludedFromSla: true,
                  startedAt: "2026-12-10T01:00:00.000Z",
                  endedAt: "2026-12-10T02:00:00.000Z",
                  originalStartedAt: "2026-12-10T01:00:00.000Z",
                  originalEndedAt: "2026-12-10T02:00:00.000Z",
                  durationSeconds: 3600,
                  durationMinutes: 60,
                  message: "Maintenance router inti Antapani",
                  exclusionReason: "Maintenance terjadwal NOC",
                },
              ]
            : []),
        ];
        const slaPercent = excluded ? 100 : 99.33;
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              month: CURRENT_WIB_MONTH,
              windowStart: "2026-11-30T17:00:00.000Z",
              windowEnd: "2026-12-11T05:00:00.000Z",
              totalWindowSeconds: 907200,
              reports: [
                {
                  ...INITIAL_SLA_REPORTS[0],
                  slaPercent,
                  meetsTarget: slaPercent >= 99.5,
                  totalDowntimeMinutes: excluded ? 0 : 10,
                  excludedMinutes: (excluded ? 10 : 0) + (manualAdded ? 60 : 0),
                  incidents,
                },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url === "/api/admin/alerts/alt-1/sla" && init?.method === "PATCH") {
        excluded = true;
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              id: "alt-1",
              excludedFromSla: true,
              slaExclusionReason: "False positive BGP flap",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }

      if (url === "/api/admin/circuits/cir-2/sla-events" && init?.method === "POST") {
        manualAdded = true;
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              id: "man-1",
              circuitId: "cir-2",
              eventType: "MAINTENANCE",
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }

      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<AdminSlaPanel customers={MOCK_CUSTOMERS} onSessionExpired={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getAllByText("99.33%").length).toBeGreaterThanOrEqual(1);
    });

    // Verify showCustomerColumn rendered Customer header
    expect(screen.getAllByText("Customer").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("PT Maju Jaya").length).toBeGreaterThanOrEqual(1);

    // Exclude alert
    const slaCounted = screen.getByTestId("sla-counted-incidents");
    const excludeTrigger = within(slaCounted).getAllByRole("button", {
      name: /Kecualikan/i,
    })[0];
    fireEvent.click(excludeTrigger);

    const reasonInput = within(slaCounted).getByPlaceholderText(/Alasan pengecualian/i);
    fireEvent.change(reasonInput, { target: { value: "False positive BGP flap" } });
    fireEvent.click(within(slaCounted).getByRole("button", { name: /Konfirmasi Kecualikan/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/alerts/alt-1/sla",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            excludedFromSla: true,
            slaExclusionReason: "False positive BGP flap",
          }),
        })
      );
    });

    await waitFor(() => {
      expect(screen.getAllByText("100.00%").length).toBeGreaterThanOrEqual(1);
    });

    // Add manual SLA event
    const manualForm = screen.getByTestId("manual-sla-event-form");
    fireEvent.change(within(manualForm).getByLabelText(/Circuit/i), {
      target: { value: "cir-2" },
    });
    fireEvent.change(within(manualForm).getByLabelText(/Jenis Event/i), {
      target: { value: "MAINTENANCE" },
    });
    fireEvent.change(within(manualForm).getByLabelText(/Mulai \(WIB\)/i), {
      target: { value: "2026-12-10T08:00" },
    });
    fireEvent.change(within(manualForm).getByLabelText(/Selesai \(WIB\)/i), {
      target: { value: "2026-12-10T09:00" },
    });
    fireEvent.change(within(manualForm).getByLabelText(/Alasan \/ Catatan NOC/i), {
      target: { value: "Maintenance router inti Antapani" },
    });
    fireEvent.click(within(manualForm).getByRole("button", { name: /Simpan Event SLA/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/circuits/cir-2/sla-events",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            eventType: "MAINTENANCE",
            startedAt: "2026-12-10T08:00:00+07:00",
            endedAt: "2026-12-10T09:00:00+07:00",
            countsTowardSla: false,
            reason: "Maintenance router inti Antapani",
          }),
        })
      );
    });

    await waitFor(() => {
      expect(
        screen.getAllByText(/Maintenance router inti Antapani/i).length
      ).toBeGreaterThanOrEqual(1);
    });
  });

  it("submits Admin NOC ticket reply via POST /api/admin/tickets/[id]/replies and updates ticket state", async () => {
    const updatedTicket = {
      ...MOCK_TICKETS[0],
      status: "IN_PROGRESS" as const,
      replies: [
        {
          id: "rep-1",
          ticketId: "tkt-1",
          authorRole: "ADMIN" as const,
          authorName: "NOC Hendra",
          message: "Sedang pengecekan redaman port SFP di POP Antapani.",
          createdAt: "2026-12-11T05:05:00.000Z",
        },
      ],
    };

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/tickets/tkt-1/replies" && init?.method === "POST") {
        return new Response(
          JSON.stringify({ ok: true, data: updatedTicket }),
          { status: 201, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onTicketUpdated = vi.fn();
    render(
      <AdminTicketQueue
        tickets={MOCK_TICKETS}
        loading={false}
        errorMessage={null}
        onRefresh={vi.fn()}
        onTicketUpdated={onTicketUpdated}
        onSessionExpired={vi.fn()}
      />
    );

    expect(screen.getByText("TKT-0001")).toBeInTheDocument();
    expect(screen.getByText(/Link Backup-IX-02 putus total/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Tanggapi Tiket/i }));

    const replyInput = screen.getByLabelText(/Balasan NOC/i);
    fireEvent.change(replyInput, {
      target: { value: "Sedang pengecekan redaman port SFP di POP Antapani." },
    });
    const nextStatusSelect = screen.getByLabelText(/Ubah Status/i);
    fireEvent.change(nextStatusSelect, { target: { value: "IN_PROGRESS" } });
    fireEvent.click(screen.getByRole("button", { name: /Kirim Balasan/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/tickets/tkt-1/replies",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({
            message: "Sedang pengecekan redaman port SFP di POP Antapani.",
            nextStatus: "IN_PROGRESS",
          }),
        })
      );
    });

    expect(onTicketUpdated).toHaveBeenCalledWith(
      expect.objectContaining({ id: "tkt-1", status: "IN_PROGRESS" })
    );
  });

  it("redirects /admin to /admin/login when unauthenticated and renders AdminPage when authenticated without U+2014", async () => {
    requireAdminSessionMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Silakan masuk sebagai Admin NOC.",
    });

    await expect(
      AdminPage({ searchParams: Promise.resolve({}) })
    ).rejects.toThrow("NEXT_REDIRECT:/admin/login");
    expect(redirectMock).toHaveBeenCalledWith("/admin/login");

    requireAdminSessionMock.mockResolvedValueOnce({
      ok: true,
      session: {
        id: "sess-admin-1",
        role: "ADMIN",
        adminUserId: "adm-1",
        expiresAt: new Date(Date.now() + 3_600_000),
        adminUser: {
          id: "adm-1",
          email: "noc@passnet.id",
          name: "NOC Passnet",
          isActive: true,
        },
      },
    });

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/customers") {
        return new Response(JSON.stringify({ ok: true, data: MOCK_CUSTOMERS }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("/api/admin/alerts")) {
        return new Response(JSON.stringify({ ok: true, data: MOCK_ALERTS }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/admin/tickets") {
        return new Response(JSON.stringify({ ok: true, data: MOCK_TICKETS }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
    }) as unknown as typeof fetch;

    const pageEl = await AdminPage({ searchParams: Promise.resolve({}) });
    const { container } = render(pageEl);

    await waitFor(() => {
      expect(screen.getAllByText(/PT Maju Jaya/i).length).toBeGreaterThanOrEqual(1);
    });

    expect(screen.getAllByText(/NOC Passnet/i).length).toBeGreaterThanOrEqual(1);
    expect(container.innerHTML).not.toContain("\u2014");
  });

  it("renders AdminWorkbench tab switching cleanly", async () => {
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/customers") {
        return new Response(JSON.stringify({ ok: true, data: MOCK_CUSTOMERS }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("/api/admin/alerts")) {
        return new Response(JSON.stringify({ ok: true, data: MOCK_ALERTS }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/admin/tickets") {
        return new Response(JSON.stringify({ ok: true, data: MOCK_TICKETS }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("/api/admin/sla?")) {
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              month: CURRENT_WIB_MONTH,
              windowStart: "2026-11-30T17:00:00.000Z",
              windowEnd: "2026-12-11T05:00:00.000Z",
              totalWindowSeconds: 907200,
              reports: INITIAL_SLA_REPORTS,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: true, data: {} }), { status: 200 });
    }) as unknown as typeof fetch;

    render(<AdminWorkbench initialTab="customers" />);

    await waitFor(() => {
      expect(screen.getAllByText(/PT Maju Jaya/i).length).toBeGreaterThanOrEqual(1);
    });

    fireEvent.click(screen.getByRole("tab", { name: /Laporan SLA/i }));
    await waitFor(() => {
      expect(screen.getByRole("link", { name: /Unduh CSV SLA/i })).toBeInTheDocument();
    });
    expect(replaceMock).toHaveBeenCalledWith("/admin?tab=sla", { scroll: false });

    fireEvent.click(screen.getByRole("tab", { name: /Antrean Tiket/i }));
    await waitFor(() => {
      expect(screen.getByText("TKT-0001")).toBeInTheDocument();
    });
    expect(replaceMock).toHaveBeenCalledWith("/admin?tab=tickets", {
      scroll: false,
    });

    fireEvent.click(screen.getByRole("tab", { name: /Customer & Cacti/i }));
    await waitFor(() => {
      expect(screen.getAllByText(/PT Maju Jaya/i).length).toBeGreaterThanOrEqual(1);
    });
    expect(replaceMock).toHaveBeenCalledWith("/admin", { scroll: false });
  });

  it("supports inline customer profile edit (desktop and mobile) and active status toggle via PATCH /api/admin/customers/[id]", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url === "/api/admin/customers/cust-1" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            ok: true,
            data: {
              id: "cust-1",
              cactiUsername: "pt-maju",
              companyName:
                "companyName" in body ? body.companyName : "PT Maju Jaya",
              picName: "picName" in body ? body.picName : "Budi Santoso",
              picPhone: "picPhone" in body ? body.picPhone : "081234567890",
              isActive: "isActive" in body ? body.isActive : true,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify({ ok: false }), { status: 404 });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const onCustomerUpdated = vi.fn();
    const { container } = render(
      <CustomerTable
        customers={MOCK_CUSTOMERS}
        selectedCustomerId="cust-1"
        searchQuery=""
        loading={false}
        errorMessage={null}
        onSearchChange={vi.fn()}
        onSelectCustomer={vi.fn()}
        onCustomerUpdated={onCustomerUpdated}
        onRetry={vi.fn()}
        onSessionExpired={vi.fn()}
      />
    );

    const editButtons = screen.getAllByRole("button", {
      name: /Edit profil pt-maju/i,
    });
    // Both desktop table row and mobile card expose Edit profil button
    expect(editButtons.length).toBe(2);

    // Click mobile card edit button (second button)
    fireEvent.click(editButtons[1]);

    const companyInput = screen.getByLabelText("Nama Perusahaan");
    const picNameInput = screen.getByLabelText("Nama PIC");
    const picPhoneInput = screen.getByLabelText("Nomor HP PIC");

    fireEvent.change(companyInput, { target: { value: "PT Maju Sejahtera" } });
    fireEvent.change(picNameInput, { target: { value: "Agus Pratama" } });
    fireEvent.change(picPhoneInput, { target: { value: "081122334455" } });
    fireEvent.click(screen.getByRole("button", { name: /Simpan Profil/i }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/customers/cust-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({
            companyName: "PT Maju Sejahtera",
            picName: "Agus Pratama",
            picPhone: "081122334455",
          }),
        })
      );
    });

    expect(onCustomerUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "cust-1",
        companyName: "PT Maju Sejahtera",
        picName: "Agus Pratama",
        picPhone: "081122334455",
      })
    );

    const toggleBtn = screen.getAllByRole("button", {
      name: /Nonaktifkan pt-maju/i,
    })[0];
    fireEvent.click(toggleBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/customers/cust-1",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ isActive: false }),
        })
      );
    });

    expect(container.innerHTML).not.toContain("\u2014");
  });

  it("shows explicit Sesi Admin Berakhir state when AdminWorkbench receives 401", async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          ok: false,
          error: { code: "UNAUTHORIZED", message: "Sesi berakhir." },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const { container } = render(<AdminWorkbench initialTab="customers" />);

    await waitFor(() => {
      expect(screen.getByText("Sesi Admin Berakhir")).toBeInTheDocument();
    });

    const loginLink = screen.getByRole("link", { name: /Masuk Admin Kembali/i });
    expect(loginLink).toHaveAttribute("href", "/admin/login");
    expect(container.innerHTML).not.toContain("\u2014");
  });
});
