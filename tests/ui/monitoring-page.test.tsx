import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MonitoringDashboard } from "@/components/mrtg/MonitoringDashboard";
import MonitoringPage from "@/app/monitoring/page";
import HomePage from "@/app/page";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const redirectMock = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`);
});

const requireCustomerSessionMock = vi.fn();
const requireAdminSessionMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
    replace: vi.fn(),
  }),
  usePathname: () => "/monitoring",
  useSearchParams: () => new URLSearchParams(),
  redirect: (url: string) => redirectMock(url),
}));

vi.mock("@/services/auth/session", () => ({
  requireCustomerSession: () => requireCustomerSessionMock(),
  requireAdminSession: () => requireAdminSessionMock(),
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

const MOCK_ACTIVE_ALERTS = [
  {
    id: "alert-1",
    circuitId: "cir-2",
    customerId: "cust-1",
    alertType: "LINK_DOWN" as const,
    status: "ACTIVE" as const,
    startedAt: "2026-12-11T02:15:00.000Z",
    triggeredAt: "2026-12-11T02:21:00.000Z",
    resolvedAt: null,
    message: "Traffic 0 bps lebih dari 5 menit",
    excludedFromSla: false,
    slaExclusionReason: null,
    circuit: {
      id: "cir-2",
      cactiGraphId: 202,
      cactiRawTitle: "Backup-IX-02",
      displayAlias: null,
      displayName: "Backup-IX-02",
    },
  },
];

function createFetchMock(options?: {
  circuits?: typeof MOCK_CIRCUITS;
  alerts?: typeof MOCK_ACTIVE_ALERTS;
  syncCircuits?: typeof MOCK_CIRCUITS;
  syncStatus?: number;
  syncErrorCode?: string;
  graphStatus?: number;
  graphErrorCode?: string;
}) {
  const circuits = options?.circuits ?? MOCK_CIRCUITS;
  const alerts = options?.alerts ?? [];

  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString();
    const method = init?.method ?? "GET";

    if (url.startsWith("/api/circuits/sync") && method === "POST") {
      if (options?.syncStatus && options.syncStatus >= 400) {
        return {
          ok: false,
          status: options.syncStatus,
          json: async () => ({
            ok: false,
            error: {
              code: options.syncErrorCode ?? "CACTI_SESSION_EXPIRED",
              message: "Sesi Cacti telah kedaluwarsa. Silakan masuk kembali.",
            },
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          data: options?.syncCircuits ?? circuits,
        }),
      };
    }

    if (url.startsWith("/api/circuits")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: circuits }),
      };
    }

    if (url.startsWith("/api/alerts")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, data: alerts }),
      };
    }

    if (url.startsWith("/api/graphs/")) {
      const status = options?.graphStatus ?? 502;
      return {
        ok: false,
        status,
        json: async () => ({
          ok: false,
          error: {
            code: options?.graphErrorCode ?? "CACTI_UNREACHABLE",
            message:
              status === 401
                ? "Sesi Cacti telah kedaluwarsa. Silakan masuk kembali."
                : "Server monitoring Cacti tidak dapat dihubungi.",
          },
        }),
      };
    }

    return {
      ok: false,
      status: 404,
      json: async () => ({ ok: false, error: { code: "NOT_FOUND", message: "Not found" } }),
    };
  });
}

describe("Task 15: Customer MRTG Monitoring, Link Down Banner & Mobile Reflow UI", () => {
  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    redirectMock.mockClear();
    requireCustomerSessionMock.mockReset();
    requireAdminSessionMock.mockReset();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("switches graph range (daily/weekly/30d) and updates img src with cache-busting on Muat Ulang", async () => {
    const fetchMock = createFetchMock();
    vi.stubGlobal("fetch", fetchMock);

    render(<MonitoringDashboard />);

    const mainImg = await screen.findByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    expect(mainImg).toHaveAttribute("src", "/api/graphs/cir-1?range=daily");

    const rangeGroup = screen.getByRole("group", {
      name: /Rentang Waktu Grafik/i,
    });
    const weeklyBtn = within(rangeGroup).getByRole("button", {
      name: /Per Minggu \(7 Hari\)/i,
    });
    const thirtyDayBtn = within(rangeGroup).getByRole("button", {
      name: /30 Hari/i,
    });
    const dailyBtn = within(rangeGroup).getByRole("button", {
      name: /Per Hari \(24 Jam\)/i,
    });

    expect(dailyBtn.className).toContain("min-h-11");
    expect(weeklyBtn.className).toContain("min-h-11");
    expect(thirtyDayBtn.className).toContain("min-h-11");

    fireEvent.click(weeklyBtn);
    await waitFor(() => {
      expect(mainImg).toHaveAttribute("src", "/api/graphs/cir-1?range=weekly");
    });

    fireEvent.click(thirtyDayBtn);
    await waitFor(() => {
      expect(mainImg).toHaveAttribute("src", "/api/graphs/cir-1?range=30d");
    });

    const previewRegion = screen.getByRole("region", {
      name: /Pratinjau Rentang Riwayat Lainnya/i,
    });
    const previewDailyBtn = within(previewRegion).getByRole("button", {
      name: /Per Hari \(24 Jam\)/i,
    });
    expect(previewDailyBtn.className).toContain("min-h-11");
    fireEvent.click(previewDailyBtn);
    await waitFor(() => {
      expect(mainImg).toHaveAttribute("src", "/api/graphs/cir-1?range=daily");
    });

    const refreshBtn = screen.getByRole("button", { name: /Muat Ulang/i });
    expect(refreshBtn.className).toContain("min-h-11");
    fireEvent.click(refreshBtn);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/circuits/sync",
        expect.objectContaining({ method: "POST" })
      );
      const src = mainImg.getAttribute("src") ?? "";
      expect(src).toMatch(/^\/api\/graphs\/cir-1\?range=daily&t=\d+$/);
    });
  });

  it("switches circuits via desktop tab and mobile Ganti Link selector and updates ticket CTAs", async () => {
    vi.stubGlobal("fetch", createFetchMock());

    render(<MonitoringDashboard />);

    const mainImg = await screen.findByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    expect(mainImg).toHaveAttribute("src", "/api/graphs/cir-1?range=daily");

    const backupTab = screen.getByRole("button", { name: /Backup-IX-02/i });
    expect(backupTab.className).toContain("min-h-11");
    fireEvent.click(backupTab);

    await waitFor(() => {
      const updatedImg = screen.getByAltText(/Grafik MRTG Backup-IX-02/i);
      expect(updatedImg).toHaveAttribute("src", "/api/graphs/cir-2?range=daily");
    });

    const ticketCta = screen.getByRole("link", { name: /Buat Tiket untuk Backup-IX-02/i });
    expect(ticketCta).toHaveAttribute("href", "/tickets?circuitId=cir-2");
    expect(ticketCta.className).toContain("min-h-11");

    const contextTicketBtn = screen.getByRole("link", { name: /Buat Tiket Kendala/i });
    expect(contextTicketBtn).toHaveAttribute("href", "/tickets?circuitId=cir-2");
    expect(contextTicketBtn).not.toHaveTextContent(/\+/);
    expect(contextTicketBtn.className).toContain("min-h-11");

    const mobileSelect = screen.getByLabelText(/Ganti Link/i);
    expect(mobileSelect.className).toContain("min-h-11");
    fireEvent.change(mobileSelect, { target: { value: "cir-1" } });

    await waitFor(() => {
      const revertedImg = screen.getByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
      expect(revertedImg).toHaveAttribute("src", "/api/graphs/cir-1?range=daily");
    });
  });

  it("renders LinkDownAlertBanner when active LINK_DOWN alert exists and hides it when empty", async () => {
    vi.stubGlobal("fetch", createFetchMock({ alerts: MOCK_ACTIVE_ALERTS }));

    render(<MonitoringDashboard />);

    const banner = await screen.findByRole("alert");
    expect(banner).toHaveTextContent(/Link Down \(> 5 Menit\)/i);
    expect(banner).toHaveTextContent(/Backup-IX-02/);
    expect(banner).toHaveTextContent(/ID #202/);
    expect(banner).toHaveTextContent(/WIB/);

    const bannerCta = within(banner).getByRole("link", {
      name: /Buat Tiket Circuit #202/i,
    });
    expect(bannerCta).toHaveAttribute("href", "/tickets?circuitId=cir-2");
    expect(bannerCta.className).toContain("min-h-11");

    cleanup();
    vi.stubGlobal("fetch", createFetchMock({ alerts: [] }));
    render(<MonitoringDashboard />);

    await screen.findByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    expect(screen.queryByText(/Link Down \(> 5 Menit\)/i)).not.toBeInTheDocument();
  });

  it("renders explicit Kosong guidance with +62 813-2442-2005 when circuits array is empty", async () => {
    vi.stubGlobal("fetch", createFetchMock({ circuits: [], alerts: [] }));

    render(<MonitoringDashboard />);

    expect(
      await screen.findByText(
        /Belum ada link Cacti terpasang di akun Anda\. Hubungi NOC Passnet di \+62 813-2442-2005\./i
      )
    ).toBeInTheDocument();
    expect(screen.getByText(/\+62 89 9224 4777/)).toBeInTheDocument();
  });

  it("renders Sesi Cacti Berakhir recovery link on 401 CACTI_SESSION_EXPIRED and Gagal Muat on 502 error", async () => {
    vi.stubGlobal(
      "fetch",
      createFetchMock({ graphStatus: 401, graphErrorCode: "CACTI_SESSION_EXPIRED" })
    );

    render(<MonitoringDashboard />);

    const mainImg = await screen.findByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    expect(screen.getByRole("status")).toHaveTextContent(/Memuat/i);

    fireEvent.error(mainImg);

    await waitFor(() => {
      expect(screen.getByText(/Sesi Cacti Berakhir/i)).toBeInTheDocument();
    });
    const reloginLink = screen.getByRole("link", { name: /Masuk Kembali/i });
    expect(reloginLink).toHaveAttribute("href", "/login");
    expect(reloginLink.className).toContain("min-h-11");

    cleanup();
    vi.stubGlobal(
      "fetch",
      createFetchMock({ graphStatus: 502, graphErrorCode: "CACTI_UNREACHABLE" })
    );

    render(<MonitoringDashboard />);
    const retryImg = await screen.findByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    fireEvent.error(retryImg);

    await waitFor(() => {
      expect(screen.getByText(/Gagal Muat/i)).toBeInTheDocument();
    });
    const errorAlert = screen.getByRole("alert");
    const retryBtn = within(errorAlert).getByRole("button", {
      name: /Muat Ulang/i,
    });
    expect(retryBtn.className).toContain("min-h-11");
  });

  it("prompts re-login when POST /api/circuits/sync returns 401 CACTI_SESSION_EXPIRED", async () => {
    vi.stubGlobal(
      "fetch",
      createFetchMock({ syncStatus: 401, syncErrorCode: "CACTI_SESSION_EXPIRED" })
    );

    render(<MonitoringDashboard />);

    await screen.findByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    fireEvent.click(screen.getByRole("button", { name: /Muat Ulang/i }));

    await waitFor(() => {
      expect(screen.getByText(/Sesi Cacti Berakhir/i)).toBeInTheDocument();
    });
    expect(screen.getByRole("link", { name: /Masuk Kembali/i })).toHaveAttribute(
      "href",
      "/login"
    );
  });

  it("renders Sesi Cacti Berakhir and /login link (not Kosong) when GET /api/circuits returns 401", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/circuits")) {
          return {
            ok: false,
            status: 401,
            json: async () => ({
              ok: false,
              error: {
                code: "UNAUTHORIZED",
                message: "Silakan masuk terlebih dahulu.",
              },
            }),
          };
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, data: [] }),
        };
      })
    );

    render(<MonitoringDashboard />);

    await waitFor(() => {
      expect(screen.getByText(/Sesi Cacti Berakhir/i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Belum ada link Cacti terpasang/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Masuk Kembali/i })).toHaveAttribute(
      "href",
      "/login"
    );
  });

  it("ignores stale handleImageError probe after switching range and aborts in-flight probe", async () => {
    let rejectOrResolveProbe: ((val: unknown) => void) | null = null;
    let capturedSignal: AbortSignal | undefined;

    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/circuits")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, data: MOCK_CIRCUITS }),
          };
        }
        if (url.startsWith("/api/alerts")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, data: [] }),
          };
        }
        if (url.startsWith("/api/graphs/")) {
          capturedSignal = init?.signal ?? undefined;
          return new Promise((resolve) => {
            rejectOrResolveProbe = resolve;
          });
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<MonitoringDashboard />);

    const dailyImg = await screen.findByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    fireEvent.error(dailyImg);

    await waitFor(() => {
      expect(rejectOrResolveProbe).not.toBeNull();
    });

    const rangeGroup = screen.getByRole("group", {
      name: /Rentang Waktu Grafik/i,
    });
    fireEvent.click(
      within(rangeGroup).getByRole("button", { name: /Per Minggu \(7 Hari\)/i })
    );

    await waitFor(() => {
      expect(
        screen.getByAltText(/Grafik MRTG Main Fiber 1Gbps/i)
      ).toHaveAttribute("src", "/api/graphs/cir-1?range=weekly");
    });

    expect(capturedSignal?.aborted).toBe(true);

    rejectOrResolveProbe!({
      ok: false,
      status: 502,
      json: async () => ({
        ok: false,
        error: {
          code: "CACTI_UNREACHABLE",
          message: "Server monitoring Cacti tidak dapat dihubungi.",
        },
      }),
    });

    await waitFor(() => {
      expect(screen.queryByText(/Gagal Muat/i)).not.toBeInTheDocument();
    });
    const weeklyImg = screen.getByAltText(/Grafik MRTG Main Fiber 1Gbps/i);
    expect(weeklyImg).toHaveAttribute("src", "/api/graphs/cir-1?range=weekly");
  });

  it("renders Gagal Muat when GET /api/circuits returns 500 and recovers on Muat Ulang retry", async () => {
    let circuitsAttempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/circuits")) {
          circuitsAttempts += 1;
          if (circuitsAttempts === 1) {
            return {
              ok: false,
              status: 500,
              json: async () => ({
                ok: false,
                error: {
                  code: "INTERNAL_ERROR",
                  message: "Gagal memuat daftar circuit dari server.",
                },
              }),
            };
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, data: MOCK_CIRCUITS }),
          };
        }
        if (url.startsWith("/api/alerts")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, data: [] }),
          };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );

    render(<MonitoringDashboard />);

    await waitFor(() => {
      expect(screen.getByText(/Gagal Muat/i)).toBeInTheDocument();
    });

    const alertBox = screen.getByRole("alert");
    const retryBtn = within(alertBox).getByRole("button", {
      name: /Muat Ulang/i,
    });
    expect(retryBtn.className).toContain("min-h-11");
    fireEvent.click(retryBtn);

    const recoveredImg = await screen.findByAltText(
      /Grafik MRTG Main Fiber 1Gbps/i
    );
    expect(recoveredImg).toHaveAttribute("src", "/api/graphs/cir-1?range=daily");
    expect(circuitsAttempts).toBe(2);
  });

  it("handles server page auth redirects for /monitoring and /", async () => {
    requireCustomerSessionMock.mockResolvedValue({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Silakan masuk terlebih dahulu.",
    });

    await expect(MonitoringPage()).rejects.toThrow("NEXT_REDIRECT:/login");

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
    const monitoringElement = await MonitoringPage();
    render(monitoringElement);
    expect(screen.getByText(/PT Maju Nusantara/)).toBeInTheDocument();
    expect(screen.getByText(/Monitoring Traffic MRTG/i)).toBeInTheDocument();

    await expect(HomePage()).rejects.toThrow("NEXT_REDIRECT:/monitoring");

    requireCustomerSessionMock.mockResolvedValue({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Unauthorized",
    });
    requireAdminSessionMock.mockResolvedValue({
      ok: true,
      session: {
        id: "adm-sess",
        role: "ADMIN",
        adminUserId: "adm-1",
        expiresAt: new Date(Date.now() + 60_000),
        adminUser: {
          id: "adm-1",
          email: "noc@passnet.id",
          name: "NOC Lead",
          isActive: true,
        },
      },
    });
    await expect(HomePage()).rejects.toThrow("NEXT_REDIRECT:/admin");

    requireAdminSessionMock.mockResolvedValue({
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "Unauthorized",
    });
    await expect(HomePage()).rejects.toThrow("NEXT_REDIRECT:/login");
  });
});
