import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { SlaWorkbench } from "@/components/sla/SlaWorkbench";
import { SlaSummaryTable } from "@/components/sla/SlaSummaryTable";
import { SlaIncidentTable } from "@/components/sla/SlaIncidentTable";
import { getCurrentWibMonth } from "@/components/sla/types";
import SlaPage from "@/app/sla/page";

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
  usePathname: () => "/sla",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => redirectMock(url),
}));

vi.mock("@/services/auth/session", () => ({
  requireCustomerSession: () => requireCustomerSessionMock(),
}));

const CURRENT_WIB_MONTH = getCurrentWibMonth();

const MOCK_REPORTS = [
  {
    month: "2026-11",
    windowStart: "2026-10-31T17:00:00.000Z",
    windowEnd: "2026-11-30T17:00:00.000Z",
    totalWindowSeconds: 2592000,
    circuitId: "cir-1",
    customerId: "cust-1",
    customerName: "PT Maju Jaya",
    label: "Main Fiber 1Gbps",
    cactiGraphId: 101,
    targetSlaPercent: 99.5,
    hasData: true,
    slaPercent: 99.97,
    meetsTarget: true,
    totalDowntimeSeconds: 780,
    totalDowntimeMinutes: 13,
    excludedMinutes: 45,
    incidents: [
      {
        id: "inc-down-1",
        source: "ALERT" as const,
        kind: "LINK_DOWN" as const,
        countsTowardSla: true,
        excludedFromSla: false,
        startedAt: "2026-11-10T01:00:00.000Z",
        endedAt: "2026-11-10T01:13:00.000Z",
        originalStartedAt: "2026-11-10T01:00:00.000Z",
        originalEndedAt: "2026-11-10T01:13:00.000Z",
        durationSeconds: 780,
        durationMinutes: 13,
        message: "Traffic 0 bps lebih dari 5 menit",
        exclusionReason: null,
      },
      {
        id: "inc-maint-1",
        source: "MANUAL" as const,
        kind: "MAINTENANCE" as const,
        countsTowardSla: false,
        excludedFromSla: true,
        startedAt: "2026-11-15T18:00:00.000Z",
        endedAt: "2026-11-15T18:45:00.000Z",
        originalStartedAt: "2026-11-15T18:00:00.000Z",
        originalEndedAt: "2026-11-15T18:45:00.000Z",
        durationSeconds: 2700,
        durationMinutes: 45,
        message: "Maintenance splicing FO Antapani",
        exclusionReason: "Maintenance terjadwal NOC",
      },
    ],
  },
  {
    month: "2026-11",
    windowStart: "2026-10-31T17:00:00.000Z",
    windowEnd: "2026-11-30T17:00:00.000Z",
    totalWindowSeconds: 2592000,
    circuitId: "cir-2",
    customerId: "cust-1",
    customerName: "PT Maju Jaya",
    label: "Backup-IX-02",
    cactiGraphId: 202,
    targetSlaPercent: 99.5,
    hasData: true,
    slaPercent: 98.2,
    meetsTarget: false,
    totalDowntimeSeconds: 46656,
    totalDowntimeMinutes: 777.6,
    excludedMinutes: 0,
    incidents: [
      {
        id: "inc-down-2",
        source: "ALERT" as const,
        kind: "LINK_DOWN" as const,
        countsTowardSla: true,
        excludedFromSla: false,
        startedAt: "2026-11-20T03:00:00.000Z",
        endedAt: "2026-11-20T15:57:36.000Z",
        originalStartedAt: "2026-11-20T03:00:00.000Z",
        originalEndedAt: "2026-11-20T15:57:36.000Z",
        durationSeconds: 46656,
        durationMinutes: 777.6,
        message: "Putus kabel distribusi FO",
        exclusionReason: null,
      },
    ],
  },
  {
    month: "2026-11",
    windowStart: "2026-10-31T17:00:00.000Z",
    windowEnd: "2026-11-30T17:00:00.000Z",
    totalWindowSeconds: 2592000,
    circuitId: "cir-3",
    customerId: "cust-1",
    customerName: "PT Maju Jaya",
    label: "New Branch Link",
    cactiGraphId: 303,
    targetSlaPercent: 99.5,
    hasData: false,
    slaPercent: null,
    meetsTarget: null,
    totalDowntimeSeconds: 0,
    totalDowntimeMinutes: 0,
    excludedMinutes: 0,
    incidents: [],
  },
];

function makeSlaApiPayload(
  month: string,
  reports = MOCK_REPORTS.map((r) => ({ ...r, month }))
) {
  return {
    ok: true,
    data: {
      month,
      windowStart: "2026-10-31T17:00:00.000Z",
      windowEnd: "2026-11-30T17:00:00.000Z",
      totalWindowSeconds: 2592000,
      reports,
    },
  };
}

describe("Customer Monthly SLA Report UI (/sla)", () => {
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

  it("computes WIB YYYY-MM correctly across UTC midnight boundary", () => {
    const utcLateNight = new Date("2026-11-30T20:00:00.000Z");
    expect(getCurrentWibMonth(utcLateNight)).toBe("2026-12");
  });

  it("fetches /api/sla?month=<WIB> on mount, re-fetches on month and circuit change, and updates CSV export href", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      const parsed = new URL(url, "https://mrtg.passnet.id");
      const month = parsed.searchParams.get("month") ?? CURRENT_WIB_MONTH;
      const circuitId = parsed.searchParams.get("circuitId");
      const reports = circuitId
        ? MOCK_REPORTS.filter((r) => r.circuitId === circuitId).map((r) => ({
            ...r,
            month,
          }))
        : MOCK_REPORTS.map((r) => ({ ...r, month }));

      return new Response(JSON.stringify(makeSlaApiPayload(month, reports)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(
      <SlaWorkbench companyName="PT Maju Jaya" cactiUsername="pt-maju" />
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/sla?month=${CURRENT_WIB_MONTH}`,
        expect.anything()
      );
    });

    const csvLinkInitial = screen.getByRole("link", { name: /Unduh CSV/i });
    expect(csvLinkInitial).toHaveAttribute(
      "href",
      `/api/sla/export?month=${CURRENT_WIB_MONTH}&format=csv`
    );

    const monthInput = screen.getByLabelText(/Bulan Laporan/i);
    fireEvent.change(monthInput, { target: { value: "2026-11" } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/sla?month=2026-11",
        expect.anything()
      );
    });

    expect(
      screen.getByRole("link", { name: /Unduh CSV/i })
    ).toHaveAttribute("href", "/api/sla/export?month=2026-11&format=csv");

    const circuitSelect = screen.getByLabelText(/Filter Circuit/i);
    fireEvent.change(circuitSelect, { target: { value: "cir-1" } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/sla?month=2026-11&circuitId=cir-1",
        expect.anything()
      );
    });

    expect(
      screen.getByRole("link", { name: /Unduh CSV/i })
    ).toHaveAttribute(
      "href",
      "/api/sla/export?month=2026-11&circuitId=cir-1&format=csv"
    );

    // Switching back to Semua Circuit omits circuitId cleanly
    fireEvent.change(circuitSelect, { target: { value: "" } });

    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/sla?month=2026-11",
        expect.anything()
      );
    });

    expect(
      screen.getByRole("link", { name: /Unduh CSV/i })
    ).toHaveAttribute("href", "/api/sla/export?month=2026-11&format=csv");
  });

  it("renders 99.97% (Memenuhi Target), 98.20% (Di Bawah Target), and hasData: false (Belum Ada Data)", async () => {
    render(<SlaSummaryTable reports={MOCK_REPORTS} />);

    expect(screen.getAllByText("99.97%").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Memenuhi Target").length).toBeGreaterThanOrEqual(
      1
    );

    expect(screen.getAllByText("98.20%").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("Di Bawah Target").length).toBeGreaterThanOrEqual(
      1
    );

    expect(screen.getAllByText("Belum Ada Data").length).toBeGreaterThanOrEqual(
      2
    );
    expect(screen.getAllByText("Main Fiber 1Gbps").length).toBeGreaterThanOrEqual(
      1
    );
    expect(screen.getAllByText("Backup-IX-02").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("New Branch Link").length).toBeGreaterThanOrEqual(
      1
    );
  });

  it("lists automatic LINK_DOWN incidents and excluded MAINTENANCE events separately in SlaIncidentTable", () => {
    render(<SlaIncidentTable reports={MOCK_REPORTS} />);

    const slaSection = screen.getByTestId("sla-counted-incidents");
    const excludedSection = screen.getByTestId("sla-excluded-incidents");

    expect(
      within(slaSection).getAllByText(/Traffic 0 bps lebih dari 5 menit/i).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(slaSection).getAllByText(/Putus kabel distribusi FO/i).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(slaSection).queryByText(/Maintenance splicing FO Antapani/i)
    ).not.toBeInTheDocument();

    expect(
      within(excludedSection).getAllByText(/Maintenance splicing FO Antapani/i)
        .length
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(excludedSection).getAllByText(/Maintenance terjadwal NOC/i).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(excludedSection).queryByText(/Traffic 0 bps lebih dari 5 menit/i)
    ).not.toBeInTheDocument();
  });

  it("triggers window.print() on Cetak / Simpan PDF and includes PT PASS INTERNET INDONESIA letterhead", async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify(makeSlaApiPayload(CURRENT_WIB_MONTH)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const { container } = render(
      <SlaWorkbench companyName="PT Maju Jaya" cactiUsername="pt-maju" />
    );

    await waitFor(() => {
      expect(screen.getAllByText("99.97%").length).toBeGreaterThanOrEqual(1);
    });

    const printBtn = screen.getByRole("button", { name: /Cetak \/ Simpan PDF/i });
    expect(printBtn.className).toContain("min-h-11");
    expect(printBtn.className).toContain("no-print");

    fireEvent.click(printBtn);
    expect(window.print).toHaveBeenCalledTimes(1);

    const letterhead = screen.getByTestId("sla-print-letterhead");
    expect(letterhead).toHaveTextContent("PT PASS INTERNET INDONESIA (Passnet)");
    expect(letterhead).toHaveTextContent(
      "Jl Kalijati Indah Barat No 48, Antapani Kulon, Bandung, Jawa Barat 40291"
    );
    expect(letterhead).toHaveTextContent("+62 813-2442-2005");
    expect(letterhead).toHaveTextContent("PT Maju Jaya");
    expect(letterhead).toHaveTextContent("WIB");

    // Ensure zero U+2014 em dashes anywhere in rendered HTML
    expect(container.innerHTML).not.toContain("\u2014");
  });

  it("renders explicit Memuat, Kosong, Gagal Muat with retry, and 401 Sesi Portal Berakhir states", async () => {
    // 1. Memuat (pending)
    let resolvePending: (res: Response) => void = () => {};
    globalThis.fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvePending = resolve;
        })
    ) as unknown as typeof fetch;

    render(<SlaWorkbench companyName="PT Maju Jaya" cactiUsername="pt-maju" />);

    expect(screen.getByText(/Memuat laporan SLA/i)).toBeInTheDocument();

    // Resolve with Empty (Kosong)
    resolvePending(
      new Response(JSON.stringify(makeSlaApiPayload(CURRENT_WIB_MONTH, [])), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Belum ada circuit untuk laporan SLA/i)
      ).toBeInTheDocument();
    });

    // 2. Gagal Muat + Retry
    cleanup();
    let attempt = 0;
    globalThis.fetch = vi.fn(async () => {
      attempt += 1;
      if (attempt === 1) {
        return new Response(
          JSON.stringify({
            ok: false,
            error: { code: "INTERNAL_ERROR", message: "Gagal menghitung SLA." },
          }),
          { status: 500, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(JSON.stringify(makeSlaApiPayload(CURRENT_WIB_MONTH)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    render(<SlaWorkbench companyName="PT Maju Jaya" cactiUsername="pt-maju" />);

    await waitFor(() => {
      expect(screen.getByText(/Gagal Muat/i)).toBeInTheDocument();
    });
    expect(screen.getByText(/Gagal menghitung SLA/i)).toBeInTheDocument();

    const retryBtn = screen.getByRole("button", { name: /Muat Ulang/i });
    expect(retryBtn.className).toContain("min-h-11");
    fireEvent.click(retryBtn);

    await waitFor(() => {
      expect(screen.getAllByText("99.97%").length).toBeGreaterThanOrEqual(1);
    });

    // 3. 401 Session Expired
    cleanup();
    globalThis.fetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          ok: false,
          error: {
            code: "UNAUTHORIZED",
            message: "Silakan masuk terlebih dahulu.",
          },
        }),
        { status: 401, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    render(<SlaWorkbench companyName="PT Maju Jaya" cactiUsername="pt-maju" />);

    await waitFor(() => {
      expect(screen.getByText(/Sesi Portal Berakhir/i)).toBeInTheDocument();
    });
    const loginLink = screen.getByRole("link", { name: /Masuk Kembali/i });
    expect(loginLink).toHaveAttribute("href", "/login");
    expect(loginLink.className).toContain("min-h-11");
  });

  it("enforces min-h-11 touch targets on filter controls and CSV button", async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify(makeSlaApiPayload(CURRENT_WIB_MONTH)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    render(<SlaWorkbench companyName="PT Maju Jaya" cactiUsername="pt-maju" />);

    await waitFor(() => {
      expect(screen.getAllByText("99.97%").length).toBeGreaterThanOrEqual(1);
    });

    expect(screen.getByLabelText(/Bulan Laporan/i).className).toContain("min-h-11");
    expect(screen.getByLabelText(/Filter Circuit/i).className).toContain("min-h-11");
    expect(screen.getByRole("link", { name: /Unduh CSV/i }).className).toContain(
      "min-h-11"
    );
    expect(
      screen.getByRole("button", { name: /Cetak \/ Simpan PDF/i }).className
    ).toContain("min-h-11");
  });

  it("redirects /sla to /login when session is missing and renders SlaPage when authenticated", async () => {
    requireCustomerSessionMock.mockResolvedValueOnce({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Silakan masuk terlebih dahulu.",
    });

    await expect(SlaPage()).rejects.toThrow("NEXT_REDIRECT:/login");
    expect(redirectMock).toHaveBeenCalledWith("/login");

    requireCustomerSessionMock.mockResolvedValueOnce({
      ok: true,
      session: {
        id: "sess-1",
        role: "CUSTOMER",
        customerId: "cust-1",
        cactiCookie: "Cacti=abc",
        expiresAt: new Date(Date.now() + 3_600_000),
        customer: {
          id: "cust-1",
          cactiUsername: "pt-maju",
          companyName: "PT Maju Jaya",
          picName: "Budi",
          picPhone: "08123456789",
          isActive: true,
        },
      },
    });

    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify(makeSlaApiPayload(CURRENT_WIB_MONTH)), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    const pageElement = await SlaPage();
    render(pageElement);

    expect(
      screen.getAllByText("PT Maju Jaya / pt-maju").length
    ).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Office Passnet Bandung")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getAllByText("99.97%").length).toBeGreaterThanOrEqual(1);
    });
  });
});
