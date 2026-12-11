"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Activity,
  FileBarChart2,
  LogOut,
  Ticket,
  Users,
} from "lucide-react";
import { PassnetEmblem } from "./PassnetEmblem";

export type PortalTabKey =
  | "monitoring"
  | "sla"
  | "tickets"
  | "admin-customers"
  | "admin-sla"
  | "admin-tickets";

export interface PortalHeaderProps {
  mode: "customer" | "admin";
  companyName?: string;
  cactiUsername?: string;
  adminName?: string;
  adminEmail?: string;
  activeTab?: PortalTabKey;
}

interface NavTab {
  key: PortalTabKey;
  label: string;
  href: string;
  icon: "monitoring" | "sla" | "tickets" | "customers";
}

const CUSTOMER_TABS: NavTab[] = [
  {
    key: "monitoring",
    label: "Monitoring Traffic",
    href: "/monitoring",
    icon: "monitoring",
  },
  {
    key: "sla",
    label: "Laporan SLA",
    href: "/sla",
    icon: "sla",
  },
  {
    key: "tickets",
    label: "Tiket Kendala",
    href: "/tickets",
    icon: "tickets",
  },
];

const ADMIN_TABS: NavTab[] = [
  {
    key: "admin-customers",
    label: "Customer & Cacti",
    href: "/admin",
    icon: "customers",
  },
  {
    key: "admin-sla",
    label: "Laporan SLA",
    href: "/admin?tab=sla",
    icon: "sla",
  },
  {
    key: "admin-tickets",
    label: "Antrean Tiket",
    href: "/admin?tab=tickets",
    icon: "tickets",
  },
];

function TabIcon({ icon }: { icon: NavTab["icon"] }) {
  if (icon === "monitoring") {
    return <Activity className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  if (icon === "sla") {
    return <FileBarChart2 className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  if (icon === "customers") {
    return <Users className="h-4 w-4 shrink-0" aria-hidden="true" />;
  }
  return <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />;
}

interface PortalHeaderViewProps extends PortalHeaderProps {
  adminQueryTab: string | null;
}

function PortalHeaderView({
  mode,
  companyName,
  cactiUsername,
  adminName,
  adminEmail,
  activeTab,
  adminQueryTab,
}: PortalHeaderViewProps) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const [clickedTab, setClickedTab] = useState<PortalTabKey | null>(null);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    setClickedTab(null);
  }, [pathname, adminQueryTab]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    const handlePopState = () => setClickedTab(null);
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, []);

  const resolvedActiveTab: PortalTabKey = (() => {
    if (activeTab) {
      return activeTab;
    }
    if (clickedTab) {
      return clickedTab;
    }
    if (mode === "admin") {
      if (adminQueryTab === "sla") {
        return "admin-sla";
      }
      if (adminQueryTab === "tickets") {
        return "admin-tickets";
      }
      return "admin-customers";
    }
    if (pathname.startsWith("/sla")) {
      return "sla";
    }
    if (pathname.startsWith("/tickets")) {
      return "tickets";
    }
    return "monitoring";
  })();

  const tabs = mode === "admin" ? ADMIN_TABS : CUSTOMER_TABS;

  const identityText =
    mode === "admin"
      ? [adminName, adminEmail].filter(Boolean).join(" / ") || "NOC Passnet"
      : [companyName, cactiUsername].filter(Boolean).join(" / ") ||
        "Customer Corporate";

  async function handleLogout() {
    if (isLoggingOut) {
      return;
    }
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Redirect to login even if logout request fails on transient network errors.
    } finally {
      setIsLoggingOut(false);
      router.push(mode === "admin" ? "/admin/login" : "/login");
      router.refresh();
    }
  }

  return (
    <>
      <header className="no-print border-b border-[#D7E0EC] bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link
              href={mode === "admin" ? "/admin" : "/monitoring"}
              className="flex min-h-11 items-center gap-3 md:min-h-0"
            >
              <PassnetEmblem size={32} />
              <div>
                <p className="font-heading text-[18px] font-bold leading-none text-[#12264A]">
                  Passnet
                </p>
                <p className="mt-0.5 text-[12px] font-medium text-[#4E5D73]">
                  PT PASS INTERNET INDONESIA
                </p>
              </div>
            </Link>

            <nav
              aria-label={
                mode === "admin" ? "Navigasi Admin NOC" : "Navigasi Portal Customer"
              }
              className="hidden items-center gap-2 md:flex"
            >
              {tabs.map((tab) => {
                const isActive = resolvedActiveTab === tab.key;
                return (
                  <Link
                    key={tab.key}
                    href={tab.href}
                    onClick={() => setClickedTab(tab.key)}
                    aria-current={isActive ? "page" : undefined}
                    className={`inline-flex items-center gap-2 border-b-2 px-3 py-2 text-[14px] transition-colors ${
                      isActive
                        ? "border-[#2155A4] font-semibold text-[#12264A]"
                        : "border-transparent font-medium text-[#4E5D73] hover:text-[#12264A]"
                    }`}
                  >
                    <TabIcon icon={tab.icon} />
                    <span>{tab.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-[14px] font-medium text-[#12264A] sm:inline">
              {identityText}
            </span>

            <span className="rounded-[4px] bg-[#EBF2FC] px-2.5 py-1 text-[12px] font-semibold text-[#2155A4]">
              {mode === "admin" ? "Admin NOC" : "Read-Only"}
            </span>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-[6px] border border-[#D7E0EC] bg-white px-3 py-1.5 text-[14px] font-semibold text-[#A83254] transition-colors hover:bg-[#FDF0F4] disabled:opacity-60 md:min-h-9"
            >
              <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isLoggingOut ? "Keluar..." : "Keluar"}</span>
            </button>
          </div>
        </div>
      </header>

      <nav
        aria-label="Navigasi Bawah Mobile"
        className="no-print fixed inset-x-0 bottom-0 z-40 grid min-h-[60px] grid-cols-3 border-t border-[#D7E0EC] bg-white md:hidden"
      >
        {tabs.map((tab) => {
          const isActive = resolvedActiveTab === tab.key;
          return (
            <Link
              key={tab.key}
              href={tab.href}
              onClick={() => setClickedTab(tab.key)}
              aria-current={isActive ? "page" : undefined}
              className={`flex min-h-[60px] flex-col items-center justify-center gap-1 border-t-2 px-2 py-2 text-center text-[12px] ${
                isActive
                  ? "border-[#2155A4] bg-[#EBF2FC] font-semibold text-[#12264A]"
                  : "border-transparent font-medium text-[#4E5D73]"
              }`}
            >
              <TabIcon icon={tab.icon} />
              <span className="leading-tight">{tab.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

function PortalHeaderWithSearchParams(props: PortalHeaderProps) {
  const searchParams =
    typeof useSearchParams === "function" ? useSearchParams() : null;
  const adminQueryTab = searchParams?.get("tab") ?? null;
  return <PortalHeaderView {...props} adminQueryTab={adminQueryTab} />;
}

export function PortalHeader(props: PortalHeaderProps) {
  return (
    <Suspense fallback={<PortalHeaderView {...props} adminQueryTab={null} />}>
      <PortalHeaderWithSearchParams {...props} />
    </Suspense>
  );
}
