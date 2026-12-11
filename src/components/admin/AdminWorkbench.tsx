"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FileBarChart2, Ticket, Users } from "lucide-react";
import { ActiveAlertsPanel } from "./ActiveAlertsPanel";
import { AdminSlaPanel } from "./AdminSlaPanel";
import { AdminTicketQueue } from "./AdminTicketQueue";
import { CircuitInspectorRail } from "./CircuitInspectorRail";
import { CustomerTable } from "./CustomerTable";
import {
  type AdminAlertDto,
  adminAlertsApiResponseSchema,
  type AdminCustomerDto,
  adminCustomersApiResponseSchema,
  type AdminTabKey,
  type AdminTicketDto,
  adminTicketsApiResponseSchema,
  apiErrorEnvelopeSchema,
  parseAdminTab,
} from "./types";

export interface AdminWorkbenchProps {
  initialTab?: AdminTabKey;
}

const WORKBENCH_TABS: Array<{
  key: AdminTabKey;
  label: string;
  icon: "customers" | "sla" | "tickets";
}> = [
  { key: "customers", label: "Customer & Cacti", icon: "customers" },
  { key: "sla", label: "Laporan SLA", icon: "sla" },
  { key: "tickets", label: "Antrean Tiket", icon: "tickets" },
];

function AdminTabQuerySync({
  onTabFromUrl,
}: {
  onTabFromUrl: (tab: AdminTabKey) => void;
}) {
  const searchParams =
    typeof useSearchParams === "function" ? useSearchParams() : null;
  const rawTab = searchParams?.get("tab") ?? null;
  const previousRawTabRef = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    const prev = previousRawTabRef.current;
    previousRawTabRef.current = rawTab;

    if (prev === undefined) {
      if (rawTab === "sla" || rawTab === "tickets") {
        onTabFromUrl(parseAdminTab(rawTab));
      }
      return;
    }

    if (prev !== rawTab) {
      onTabFromUrl(parseAdminTab(rawTab));
    }
  }, [rawTab, onTabFromUrl]);

  return null;
}

export function AdminWorkbench({
  initialTab = "customers",
}: AdminWorkbenchProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<AdminTabKey>(initialTab);
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  const [customers, setCustomers] = useState<AdminCustomerDto[]>([]);
  const [customersLoading, setCustomersLoading] = useState<boolean>(true);
  const [customersError, setCustomersError] = useState<string | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null
  );
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [alerts, setAlerts] = useState<AdminAlertDto[]>([]);
  const [alertsLoading, setAlertsLoading] = useState<boolean>(true);
  const [alertsError, setAlertsError] = useState<string | null>(null);

  const [tickets, setTickets] = useState<AdminTicketDto[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState<boolean>(true);
  const [ticketsError, setTicketsError] = useState<string | null>(null);

  const handleSessionExpired = useCallback(() => {
    setSessionExpired(true);
  }, []);

  const handleTabFromUrl = useCallback((tab: AdminTabKey) => {
    setActiveTab(tab);
  }, []);

  const selectTab = useCallback(
    (key: AdminTabKey) => {
      setActiveTab(key);
      router.replace(key === "customers" ? "/admin" : `/admin?tab=${key}`, {
        scroll: false,
      });
    },
    [router]
  );

  const loadCustomers = useCallback(
    async (signal?: AbortSignal) => {
      setCustomersLoading(true);
      setCustomersError(null);
      try {
        const response = await fetch("/api/admin/customers", { signal });
        if (signal?.aborted) {
          return;
        }
        const payload = await response.json().catch(() => null);

        if (!response.ok) {
          if (response.status === 401) {
            handleSessionExpired();
            return;
          }
          const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
          setCustomersError(
            (parsedError.success && parsedError.data.error.message) ||
              "Gagal memuat daftar customer Cacti."
          );
          return;
        }

        const parsed = adminCustomersApiResponseSchema.safeParse(payload);
        if (!parsed.success) {
          setCustomersError("Format data customer dari server tidak valid.");
          return;
        }

        const nextCustomers = parsed.data.data;
        setCustomers(nextCustomers);
        setSelectedCustomerId((prev) => {
          if (prev && nextCustomers.some((item) => item.id === prev)) {
            return prev;
          }
          return nextCustomers[0]?.id ?? null;
        });
      } catch (error) {
        if (
          signal?.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        setCustomersError("Tidak dapat terhubung ke server saat memuat customer.");
      } finally {
        if (!signal?.aborted) {
          setCustomersLoading(false);
        }
      }
    },
    [handleSessionExpired]
  );

  const loadAlerts = useCallback(
    async (signal?: AbortSignal) => {
      setAlertsLoading(true);
      setAlertsError(null);
      try {
        const response = await fetch("/api/admin/alerts?status=ACTIVE", {
          signal,
        });
        if (signal?.aborted) {
          return;
        }
        const payload = await response.json().catch(() => null);

        if (!response.ok) {
          if (response.status === 401) {
            handleSessionExpired();
            return;
          }
          const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
          setAlertsError(
            (parsedError.success && parsedError.data.error.message) ||
              "Gagal memuat alert link down aktif."
          );
          return;
        }

        const parsed = adminAlertsApiResponseSchema.safeParse(payload);
        if (!parsed.success) {
          setAlertsError("Format data alert dari server tidak valid.");
          return;
        }

        setAlerts(parsed.data.data);
      } catch (error) {
        if (
          signal?.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        setAlertsError("Tidak dapat terhubung ke server saat memuat alert.");
      } finally {
        if (!signal?.aborted) {
          setAlertsLoading(false);
        }
      }
    },
    [handleSessionExpired]
  );

  const loadTickets = useCallback(
    async (signal?: AbortSignal) => {
      setTicketsLoading(true);
      setTicketsError(null);
      try {
        const response = await fetch("/api/admin/tickets", { signal });
        if (signal?.aborted) {
          return;
        }
        const payload = await response.json().catch(() => null);

        if (!response.ok) {
          if (response.status === 401) {
            handleSessionExpired();
            return;
          }
          const parsedError = apiErrorEnvelopeSchema.safeParse(payload);
          setTicketsError(
            (parsedError.success && parsedError.data.error.message) ||
              "Gagal memuat antrean tiket customer."
          );
          return;
        }

        const parsed = adminTicketsApiResponseSchema.safeParse(payload);
        if (!parsed.success) {
          setTicketsError("Format data antrean tiket dari server tidak valid.");
          return;
        }

        setTickets(parsed.data.data);
      } catch (error) {
        if (
          signal?.aborted ||
          (error instanceof DOMException && error.name === "AbortError")
        ) {
          return;
        }
        setTicketsError("Tidak dapat terhubung ke server saat memuat tiket.");
      } finally {
        if (!signal?.aborted) {
          setTicketsLoading(false);
        }
      }
    },
    [handleSessionExpired]
  );

  useEffect(() => {
    const controller = new AbortController();
    void Promise.all([
      loadCustomers(controller.signal),
      loadAlerts(controller.signal),
      loadTickets(controller.signal),
    ]);
    return () => {
      controller.abort();
    };
  }, [loadCustomers, loadAlerts, loadTickets]);

  const refreshCustomersAndAlerts = useCallback(async () => {
    await Promise.all([loadCustomers(), loadAlerts()]);
  }, [loadCustomers, loadAlerts]);

  const handleCustomerUpdated = useCallback((updated: AdminCustomerDto) => {
    setCustomers((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
  }, []);

  const handleTicketUpdated = useCallback((updated: AdminTicketDto) => {
    setTickets((prev) =>
      prev.map((item) => (item.id === updated.id ? updated : item))
    );
  }, []);

  const selectedCustomer = useMemo(
    () => customers.find((item) => item.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  return (
    <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <Suspense fallback={null}>
        <AdminTabQuerySync onTabFromUrl={handleTabFromUrl} />
      </Suspense>

      <section className="no-print rounded-[8px] border border-[#D7E0EC] bg-white px-4 pt-4 sm:px-5 sm:pt-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-[#2155A4]">
              Admin NOC Workbench
            </p>
            <h1 className="mt-0.5 font-heading text-[24px] font-bold text-[#12264A]">
              Operasional Monitoring &amp; SLA Passnet
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[12px] font-medium text-[#4E5D73]">
            <span className="rounded-[4px] bg-[#EDF2F8] px-2.5 py-1 font-mono text-[#12264A]">
              {customers.length} Customer
            </span>
            <span className="rounded-[4px] bg-[#EDF2F8] px-2.5 py-1 font-mono text-[#12264A]">
              {tickets.filter((t) => t.status !== "RESOLVED").length} Tiket
              Terbuka
            </span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Menu Kerja Admin NOC"
          className="mt-4 flex flex-wrap gap-1 border-t border-[#E4EBF4] pt-2"
        >
          {WORKBENCH_TABS.map((tab) => {
            const isSelected = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => selectTab(tab.key)}
                className={`inline-flex min-h-11 items-center gap-2 border-b-2 px-3.5 py-2 text-[14px] transition-colors ${
                  isSelected
                    ? "border-[#2155A4] font-semibold text-[#12264A]"
                    : "border-transparent font-medium text-[#4E5D73] hover:text-[#12264A]"
                }`}
              >
                {tab.icon === "customers" ? (
                  <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                ) : tab.icon === "sla" ? (
                  <FileBarChart2
                    className="h-4 w-4 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <Ticket className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {sessionExpired ? (
        <section
          role="alert"
          className="rounded-[8px] border border-[#B4232C] bg-[#FDEEEF] p-5 text-[#12264A]"
        >
          <h2 className="font-heading text-[18px] font-bold text-[#B4232C]">
            Sesi Admin Berakhir
          </h2>
          <p className="mt-1 text-[14px] text-[#12264A]">
            Sesi login Admin NOC Anda telah berakhir atau tidak valid. Silakan
            masuk kembali untuk melanjutkan pengelolaan operasional.
          </p>
          <Link
            href="/admin/login"
            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-[6px] bg-[#19376D] px-4 py-2 text-[14px] font-semibold text-white hover:bg-[#12264A]"
          >
            Masuk Admin Kembali
          </Link>
        </section>
      ) : (
        <>
          <div className="no-print">
            <ActiveAlertsPanel
              alerts={alerts}
              loading={alertsLoading}
              errorMessage={alertsError}
              onRefreshAlerts={loadAlerts}
              onSessionExpired={handleSessionExpired}
            />
          </div>

          {activeTab === "customers" ? (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="min-w-0 lg:col-span-7">
                <CustomerTable
                  customers={customers}
                  selectedCustomerId={selectedCustomerId}
                  searchQuery={searchQuery}
                  loading={customersLoading}
                  errorMessage={customersError}
                  onSearchChange={setSearchQuery}
                  onSelectCustomer={setSelectedCustomerId}
                  onCustomerUpdated={handleCustomerUpdated}
                  onRetry={() => void loadCustomers()}
                  onSessionExpired={handleSessionExpired}
                />
              </div>
              <div className="min-w-0 lg:col-span-5">
                <CircuitInspectorRail
                  customer={selectedCustomer}
                  onRefreshData={refreshCustomersAndAlerts}
                  onSessionExpired={handleSessionExpired}
                />
              </div>
            </div>
          ) : activeTab === "sla" ? (
            <AdminSlaPanel
              customers={customers}
              onSessionExpired={handleSessionExpired}
            />
          ) : (
            <AdminTicketQueue
              tickets={tickets}
              loading={ticketsLoading}
              errorMessage={ticketsError}
              onRefresh={() => void loadTickets()}
              onTicketUpdated={handleTicketUpdated}
              onSessionExpired={handleSessionExpired}
            />
          )}
        </>
      )}
    </main>
  );
}
