import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import CustomerLoginPage from "@/app/login/page";
import AdminLoginPage from "@/app/admin/login/page";
import { PortalHeader } from "@/components/layout/PortalHeader";

const pushMock = vi.fn();
const refreshMock = vi.fn();
let mockedPathname = "/monitoring";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
    replace: vi.fn(),
  }),
  usePathname: () => mockedPathname,
}));

describe("Task 14: V5 Layout Shell & Login Pages", () => {
  beforeEach(() => {
    pushMock.mockReset();
    refreshMock.mockReset();
    mockedPathname = "/monitoring";
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe("Customer Login Page (/login)", () => {
    it("renders V5 corporate login fields, password visibility toggle, and Passnet Bandung contacts", () => {
      render(<CustomerLoginPage />);

      expect(
        screen.getByRole("heading", {
          name: /Pemantauan Traffic MRTG Customer Corporate/i,
        })
      ).toBeInTheDocument();

      const usernameInput = screen.getByLabelText(/Username Cacti/i);
      expect(usernameInput).toHaveAttribute("name", "username");

      const passwordInput = screen.getByLabelText(/Kata Sandi/i);
      expect(passwordInput).toHaveAttribute("name", "password");
      expect(passwordInput).toHaveAttribute("type", "password");

      const toggleBtn = screen.getByRole("button", { name: /Tampilkan/i });
      fireEvent.click(toggleBtn);
      expect(passwordInput).toHaveAttribute("type", "text");
      expect(
        screen.getByRole("button", { name: /Sembunyikan/i })
      ).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Sembunyikan/i }));
      expect(passwordInput).toHaveAttribute("type", "password");

      expect(screen.getByText(/\+62 813-2442-2005/)).toBeInTheDocument();
      expect(screen.getByText(/\+62 89 9224 4777/)).toBeInTheDocument();
      expect(
        screen.getByText(
          /Jl Kalijati Indah Barat No 48, Antapani Kulon, Bandung, Jawa Barat 40291/i
        )
      ).toBeInTheDocument();
      expect(
        screen.getAllByText(/PT PASS INTERNET INDONESIA/i).length
      ).toBeGreaterThanOrEqual(1);
      expect(screen.getByText(/Butuh Bantuan\?/i)).toBeInTheDocument();
    });

    it("submits credentials to /api/auth/login and redirects to /monitoring on success", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          data: { role: "CUSTOMER" },
        }),
      });
      vi.stubGlobal("fetch", fetchMock);

      render(<CustomerLoginPage />);

      fireEvent.change(screen.getByLabelText(/Username Cacti/i), {
        target: { value: "cust_corp_01" },
      });
      fireEvent.change(screen.getByLabelText(/Kata Sandi/i), {
        target: { value: "rahasia123" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Masuk/i }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/auth/login",
          expect.objectContaining({
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              username: "cust_corp_01",
              password: "rahasia123",
            }),
          })
        );
      });

      await waitFor(() => {
        expect(pushMock).toHaveBeenCalledWith("/monitoring");
      });
    });

    it("shows Indonesian error alert when customer login fails", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          ok: false,
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Username atau kata sandi Cacti salah.",
          },
        }),
      });
      vi.stubGlobal("fetch", fetchMock);

      render(<CustomerLoginPage />);

      fireEvent.change(screen.getByLabelText(/Username Cacti/i), {
        target: { value: "salah_user" },
      });
      fireEvent.change(screen.getByLabelText(/Kata Sandi/i), {
        target: { value: "salah_pass" },
      });

      fireEvent.click(screen.getByRole("button", { name: /Masuk/i }));

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Username atau kata sandi Cacti salah.");
      expect(pushMock).not.toHaveBeenCalled();
    });
  });

  describe("PortalHeader Navigation Shell", () => {
    it("renders all 3 customer tabs, Read-Only badge, identity, and handles logout", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, data: { loggedOut: true } }),
      });
      vi.stubGlobal("fetch", fetchMock);

      render(
        <PortalHeader
          mode="customer"
          companyName="PT Maju Nusantara"
          cactiUsername="maju_cacti"
        />
      );

      expect(
        screen.getAllByRole("link", { name: /Monitoring Traffic/i }).length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByRole("link", { name: /Laporan SLA/i }).length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByRole("link", { name: /Tiket Kendala/i }).length
      ).toBeGreaterThanOrEqual(1);

      expect(screen.getByText(/PT Maju Nusantara/)).toBeInTheDocument();
      expect(screen.getByText(/maju_cacti/)).toBeInTheDocument();
      expect(screen.getByText("Read-Only")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: /Keluar/i }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/auth/logout",
          expect.objectContaining({ method: "POST" })
        );
        expect(pushMock).toHaveBeenCalledWith("/login");
      });
    });

    it("renders Admin NOC badge and admin tabs in admin mode and logs out to /admin/login", async () => {
      mockedPathname = "/admin";
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, data: { loggedOut: true } }),
      });
      vi.stubGlobal("fetch", fetchMock);

      render(
        <PortalHeader
          mode="admin"
          adminName="NOC Lead"
          adminEmail="noc@passnet.id"
        />
      );

      expect(screen.getByText("Admin NOC")).toBeInTheDocument();
      expect(
        screen.getAllByRole("link", { name: /Customer & Cacti/i }).length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByRole("link", { name: /Laporan SLA/i }).length
      ).toBeGreaterThanOrEqual(1);
      expect(
        screen.getAllByRole("link", { name: /Antrean Tiket/i }).length
      ).toBeGreaterThanOrEqual(1);

      fireEvent.click(screen.getByRole("button", { name: /Keluar/i }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/auth/logout",
          expect.objectContaining({ method: "POST" })
        );
        expect(pushMock).toHaveBeenCalledWith("/admin/login");
      });
    });
  });

  describe("Admin NOC Login Page (/admin/login)", () => {
    it("renders Email Admin NOC, Kata Sandi toggle, and submits cleanly to /api/auth/admin/login", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          ok: true,
          data: { role: "ADMIN" },
        }),
      });
      vi.stubGlobal("fetch", fetchMock);

      render(<AdminLoginPage />);

      expect(
        screen.getByRole("heading", { name: /Masuk Admin NOC Passnet/i })
      ).toBeInTheDocument();

      const emailInput = screen.getByLabelText(/Email Admin NOC/i);
      expect(emailInput).toHaveAttribute("type", "email");

      const passwordInput = screen.getByLabelText(/Kata Sandi/i);
      expect(passwordInput).toHaveAttribute("type", "password");

      fireEvent.change(emailInput, { target: { value: "noc@passnet.id" } });
      fireEvent.change(passwordInput, { target: { value: "AdminPass123!" } });

      fireEvent.click(screen.getByRole("button", { name: /Masuk Admin NOC/i }));

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/auth/admin/login",
          expect.objectContaining({
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              email: "noc@passnet.id",
              password: "AdminPass123!",
            }),
          })
        );
      });

      await waitFor(() => {
        expect(pushMock).toHaveBeenCalledWith("/admin");
      });
    });

    it("toggles password visibility and displays error alert when admin login fails", async () => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        json: async () => ({
          ok: false,
          error: {
            code: "INVALID_CREDENTIALS",
            message: "Email atau kata sandi Admin NOC salah.",
          },
        }),
      });
      vi.stubGlobal("fetch", fetchMock);

      render(<AdminLoginPage />);

      const passwordInput = screen.getByLabelText(/Kata Sandi/i);
      fireEvent.click(screen.getByRole("button", { name: /Tampilkan/i }));
      expect(passwordInput).toHaveAttribute("type", "text");

      fireEvent.change(screen.getByLabelText(/Email Admin NOC/i), {
        target: { value: "noc@passnet.id" },
      });
      fireEvent.change(passwordInput, { target: { value: "wrong" } });

      fireEvent.click(screen.getByRole("button", { name: /Masuk Admin NOC/i }));

      const alert = await screen.findByRole("alert");
      expect(alert).toHaveTextContent("Email atau kata sandi Admin NOC salah.");
      expect(pushMock).not.toHaveBeenCalled();
    });
  });
});
