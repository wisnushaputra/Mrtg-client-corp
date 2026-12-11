import type {
  AlertStatus,
  AlertType,
  CircuitAlert,
  CustomerCircuit,
  CustomerProfile,
  PrismaClient,
  SlaEventType,
  SlaManualEvent,
} from "@prisma/client";
import { describe, expect, it } from "vitest";
import {
  calculateCircuitMonthlySla,
  mergeIntervals,
  resolveWibMonthWindow,
} from "@/services/sla/calculator";
import { escapeCsvCell, formatSlaCsv } from "@/services/sla/csv";
import {
  createManualSlaEvent,
  getAdminMonthlySla,
  getCustomerMonthlySla,
  setAlertSlaExclusion,
} from "@/services/sla/service";

function createPrismaNotFoundError(message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = "P2025";
  return err;
}

function createInMemorySlaDb() {
  const customers = new Map<string, CustomerProfile>();
  const circuits = new Map<string, CustomerCircuit>();
  const alerts = new Map<string, CircuitAlert>();
  const manualEvents = new Map<string, SlaManualEvent>();
  let seq = 1;

  const db = {
    customerCircuit: {
      findMany: async (args?: {
        where?: {
          customerId?: string;
          id?: string;
          isActive?: boolean;
        };
        include?: { customer?: boolean };
      }) => {
        const rows: Array<CustomerCircuit & { customer?: CustomerProfile | null }> = [];
        for (const circuit of circuits.values()) {
          if (args?.where?.customerId && circuit.customerId !== args.where.customerId) {
            continue;
          }
          if (args?.where?.id && circuit.id !== args.where.id) {
            continue;
          }
          if (args?.where?.isActive !== undefined && circuit.isActive !== args.where.isActive) {
            continue;
          }
          const row: CustomerCircuit & { customer?: CustomerProfile | null } = { ...circuit };
          if (args?.include?.customer) {
            const customer = customers.get(circuit.customerId) ?? null;
            row.customer = customer ? { ...customer } : null;
          }
          rows.push(row);
        }
        return rows;
      },
      findFirst: async (args?: {
        where?: { id?: string; customerId?: string; isActive?: boolean };
      }) => {
        for (const circuit of circuits.values()) {
          if (args?.where?.id && circuit.id !== args.where.id) continue;
          if (args?.where?.customerId && circuit.customerId !== args.where.customerId) continue;
          if (args?.where?.isActive !== undefined && circuit.isActive !== args.where.isActive) continue;
          return { ...circuit };
        }
        return null;
      },
      findUnique: async (args: { where: { id: string } }) => {
        const circuit = circuits.get(args.where.id);
        return circuit ? { ...circuit } : null;
      },
    },
    circuitAlert: {
      findMany: async (args?: {
        where?: {
          circuitId?: string | { in: string[] };
          alertType?: AlertType;
        };
      }) => {
        const rows: CircuitAlert[] = [];
        for (const alert of alerts.values()) {
          if (args?.where?.circuitId) {
            if (typeof args.where.circuitId === "string") {
              if (alert.circuitId !== args.where.circuitId) continue;
            } else if (!args.where.circuitId.in.includes(alert.circuitId)) {
              continue;
            }
          }
          if (args?.where?.alertType && alert.alertType !== args.where.alertType) {
            continue;
          }
          rows.push({ ...alert });
        }
        return rows;
      },
      update: async (args: {
        where: { id: string };
        data: { excludedFromSla?: boolean; slaExclusionReason?: string | null };
      }) => {
        const existing = alerts.get(args.where.id);
        if (!existing) {
          throw createPrismaNotFoundError("Record to update not found");
        }
        const updated: CircuitAlert = {
          ...existing,
          excludedFromSla: args.data.excludedFromSla ?? existing.excludedFromSla,
          slaExclusionReason:
            args.data.slaExclusionReason !== undefined
              ? args.data.slaExclusionReason
              : existing.slaExclusionReason,
          updatedAt: new Date(),
        };
        alerts.set(updated.id, updated);
        return { ...updated };
      },
    },
    slaManualEvent: {
      findMany: async (args?: {
        where?: {
          circuitId?: string | { in: string[] };
        };
      }) => {
        const rows: SlaManualEvent[] = [];
        for (const ev of manualEvents.values()) {
          if (args?.where?.circuitId) {
            if (typeof args.where.circuitId === "string") {
              if (ev.circuitId !== args.where.circuitId) continue;
            } else if (!args.where.circuitId.in.includes(ev.circuitId)) {
              continue;
            }
          }
          rows.push({ ...ev });
        }
        return rows;
      },
      create: async (args: {
        data: {
          circuitId: string;
          customerId: string;
          eventType: SlaEventType;
          startedAt: Date;
          endedAt: Date;
          countsTowardSla: boolean;
          reason: string;
          createdByAdminId: string;
        };
      }) => {
        const now = new Date();
        const created: SlaManualEvent = {
          id: `manual_${seq++}`,
          circuitId: args.data.circuitId,
          customerId: args.data.customerId,
          eventType: args.data.eventType,
          startedAt: args.data.startedAt,
          endedAt: args.data.endedAt,
          countsTowardSla: args.data.countsTowardSla,
          reason: args.data.reason,
          createdByAdminId: args.data.createdByAdminId,
          createdAt: now,
          updatedAt: now,
        };
        manualEvents.set(created.id, created);
        return { ...created };
      },
    },
  };

  return {
    db: db as unknown as PrismaClient,
    seedCustomer: (customer: CustomerProfile) => customers.set(customer.id, { ...customer }),
    seedCircuit: (circuit: CustomerCircuit) => circuits.set(circuit.id, { ...circuit }),
    seedAlert: (alert: CircuitAlert) => alerts.set(alert.id, { ...alert }),
    seedManualEvent: (ev: SlaManualEvent) => manualEvents.set(ev.id, { ...ev }),
  };
}

describe("standalone monthly SLA calculator & CSV export", () => {
  it("resolves WIB month windows including leap year Feb 29, year rollover, MTD, and rejects invalid/future months", () => {
    const feb2024 = resolveWibMonthWindow("2024-02", new Date("2026-12-11T03:00:00Z"));
    expect(feb2024.totalWindowMs).toBe(29 * 86_400_000);
    expect(feb2024.windowStart.toISOString()).toBe("2024-01-31T17:00:00.000Z");
    expect(feb2024.windowEnd.toISOString()).toBe("2024-02-29T17:00:00.000Z");

    const feb2025 = resolveWibMonthWindow("2025-02", new Date("2026-12-11T03:00:00Z"));
    expect(feb2025.totalWindowMs).toBe(28 * 86_400_000);

    const dec2025 = resolveWibMonthWindow("2025-12", new Date("2026-12-11T03:00:00Z"));
    expect(dec2025.totalWindowMs).toBe(31 * 86_400_000);
    expect(dec2025.windowEnd.toISOString()).toBe("2025-12-31T17:00:00.000Z");

    const mtdNow = new Date("2026-12-11T03:00:00Z"); // 2026-12-11 10:00 WIB
    const dec2026 = resolveWibMonthWindow("2026-12", mtdNow);
    expect(dec2026.windowStart.toISOString()).toBe("2026-11-30T17:00:00.000Z");
    expect(dec2026.windowEnd.getTime()).toBe(mtdNow.getTime());

    const dec2026Boundary = resolveWibMonthWindow("2026-12", new Date("2026-11-30T17:00:00Z"));
    expect(dec2026Boundary.totalWindowMs).toBe(0);
    const zeroWindowReport = calculateCircuitMonthlySla({
      circuit: {
        id: "c_zero",
        label: "Zero Window",
        cactiGraphId: 103,
        targetSlaPercent: 99.5,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
      window: dec2026Boundary,
      alerts: [],
      manualEvents: [],
    });
    expect(zeroWindowReport.hasData).toBe(false);
    expect(zeroWindowReport.slaPercent).toBeNull();
    expect(zeroWindowReport.meetsTarget).toBeNull();

    expect(() => resolveWibMonthWindow("2027-05", mtdNow)).toThrow("FUTURE_MONTH_NOT_ALLOWED");
    expect(() => resolveWibMonthWindow("2026-13", mtdNow)).toThrow("INVALID_MONTH");
    expect(() => resolveWibMonthWindow("2026-00", mtdNow)).toThrow("INVALID_MONTH");
    expect(() => resolveWibMonthWindow("2026-1", mtdNow)).toThrow("INVALID_MONTH");
    expect(() => resolveWibMonthWindow("invalid", mtdNow)).toThrow("INVALID_MONTH");
  });

  it("merges overlapping and touching intervals without mutating input", () => {
    const input = [
      { startMs: 300, endMs: 500 },
      { startMs: 100, endMs: 250 },
      { startMs: 200, endMs: 300 },
      { startMs: 700, endMs: 600 }, // invalid inverted interval ignored
    ];
    const snapshot = JSON.stringify(input);
    const merged = mergeIntervals(input);
    expect(merged).toEqual([{ startMs: 100, endMs: 500 }]);
    expect(JSON.stringify(input)).toBe(snapshot);
  });

  it("clips cross-month incidents, merges overlapping auto+manual intervals, and ignores excluded/maintenance events", () => {
    const window = resolveWibMonthWindow("2026-11", new Date("2026-12-11T03:00:00Z")); // 30 days = 2592000s
    const report = calculateCircuitMonthlySla({
      circuit: {
        id: "c1",
        label: "Circuit Utama",
        cactiGraphId: 101,
        targetSlaPercent: 99.5,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
      window,
      alerts: [
        // Starts Oct 31 23:50 WIB, ends Nov 01 00:10 WIB -> only 10 min (600s) inside Nov!
        {
          id: "a1",
          startedAt: new Date("2026-10-31T16:50:00Z"),
          resolvedAt: new Date("2026-10-31T17:10:00Z"),
          excludedFromSla: false,
          message: "Down lintas bulan",
        },
        // Excluded alert -> must not count toward SLA
        {
          id: "a2",
          startedAt: new Date("2026-11-10T01:00:00Z"),
          resolvedAt: new Date("2026-11-10T05:00:00Z"),
          excludedFromSla: true,
          message: "False alarm",
          slaExclusionReason: "Testing",
        },
        // HIGH_TRAFFIC alert -> must not count as LINK_DOWN downtime
        {
          id: "a3",
          alertType: "HIGH_TRAFFIC",
          startedAt: new Date("2026-11-12T01:00:00Z"),
          resolvedAt: new Date("2026-11-12T02:00:00Z"),
          excludedFromSla: false,
          message: "High traffic spike",
        },
      ],
      manualEvents: [
        // Overlaps Nov 01 00:05..00:15 WIB -> union is 00:00..00:15 = 15 min (900s), NOT 20 min!
        {
          id: "m1",
          eventType: "DOWNTIME",
          countsTowardSla: true,
          startedAt: new Date("2026-10-31T17:05:00Z"),
          endedAt: new Date("2026-10-31T17:15:00Z"),
          reason: "FO cut",
        },
        {
          id: "m2",
          eventType: "MAINTENANCE",
          countsTowardSla: false,
          startedAt: new Date("2026-11-15T17:00:00Z"),
          endedAt: new Date("2026-11-15T18:00:00Z"),
          reason: "Upgrade POP",
        },
      ],
    });

    expect(report.hasData).toBe(true);
    expect(report.totalDowntimeSeconds).toBe(900);
    expect(report.excludedMinutes).toBe(300); // 240m excluded alert + 60m maintenance
    expect(report.slaPercent).toBe(99.97);
    expect(report.meetsTarget).toBe(true);
    expect(report.incidents).toHaveLength(4);
    expect(report.incidents.filter((item) => item.countsTowardSla)).toHaveLength(2);
    expect(report.incidents.filter((item) => !item.countsTowardSla)).toHaveLength(2);
  });

  it("clips ongoing active alerts (resolvedAt: null) to windowEnd and marks meetsTarget false when below target", () => {
    const now = new Date("2026-12-01T17:00:00Z"); // exactly 24h into Dec 2026 WIB
    const window = resolveWibMonthWindow("2026-12", now);
    const report = calculateCircuitMonthlySla({
      circuit: {
        id: "c_ongoing",
        label: "Backup Link",
        cactiGraphId: 202,
        targetSlaPercent: 99.5,
        createdAt: new Date("2026-01-01T00:00:00Z"),
      },
      window,
      alerts: [
        {
          id: "a_open",
          startedAt: new Date("2026-12-01T15:00:00Z"), // 2 hours before windowEnd
          resolvedAt: null,
          excludedFromSla: false,
          message: "Active outage",
        },
      ],
      manualEvents: [],
    });

    expect(report.hasData).toBe(true);
    expect(report.totalDowntimeSeconds).toBe(7200);
    expect(report.slaPercent).toBe(91.67);
    expect(report.meetsTarget).toBe(false);
  });

  it("returns hasData: false (slaPercent: null) before circuit createdAt and neutralizes CSV formula injection", () => {
    const window = resolveWibMonthWindow("2026-10", new Date("2026-12-11T03:00:00Z"));
    const futureCircuit = calculateCircuitMonthlySla({
      circuit: {
        id: "c2",
        label: "=CMD|calc",
        cactiGraphId: 102,
        targetSlaPercent: 99.5,
        createdAt: new Date("2026-11-05T00:00:00Z"),
      },
      window,
      alerts: [],
      manualEvents: [],
    });

    expect(futureCircuit.hasData).toBe(false);
    expect(futureCircuit.slaPercent).toBeNull();
    expect(futureCircuit.meetsTarget).toBeNull();

    expect(escapeCsvCell("=CMD|calc")).toBe("'=CMD|calc");
    expect(escapeCsvCell("+1+1")).toBe("'+1+1");
    expect(escapeCsvCell("-1")).toBe("'-1");
    expect(escapeCsvCell("@SUM(A1:A2)")).toBe("'@SUM(A1:A2)");
    expect(escapeCsvCell("\tcmd")).toBe("'\tcmd");
    expect(escapeCsvCell("\rcmd")).toBe("\"\'\rcmd\"".replace("\\'", "'"));
    expect(escapeCsvCell("  =1+2")).toBe("'  =1+2");
    expect(escapeCsvCell('Circuit, "Utama"')).toBe('"Circuit, ""Utama"""');

    const csv = formatSlaCsv([futureCircuit]);
    expect(csv).toContain("'=CMD|calc");
    expect(csv).toContain("102");
    expect(csv).toContain("Belum Ada Data");
    expect(csv).not.toContain("\u2014");
  });

  it("queries customer and admin SLA reports from DB, enforces anti-IDOR, and supports alert exclusion + manual events", async () => {
    const harness = createInMemorySlaDb();
    const baseTime = new Date("2026-01-01T00:00:00Z");

    harness.seedCustomer({
      id: "cust_1",
      cactiUsername: "corp_alpha",
      companyName: "PT Alpha Network",
      picName: "Budi",
      picPhone: "08123",
      isActive: true,
      lastSyncedAt: baseTime,
      createdAt: baseTime,
      updatedAt: baseTime,
    });
    harness.seedCustomer({
      id: "cust_2",
      cactiUsername: "corp_beta",
      companyName: "PT Beta Media",
      picName: "Sari",
      picPhone: "08456",
      isActive: true,
      lastSyncedAt: baseTime,
      createdAt: baseTime,
      updatedAt: baseTime,
    });

    harness.seedCircuit({
      id: "cir_1",
      customerId: "cust_1",
      cactiGraphId: 301,
      cactiRawTitle: "Alpha - Main",
      displayAlias: "Alpha Primary",
      description: null,
      source: "SYNCED",
      targetSlaPercent: 99.5,
      isActive: true,
      createdAt: baseTime,
      updatedAt: baseTime,
    });
    harness.seedCircuit({
      id: "cir_2",
      customerId: "cust_2",
      cactiGraphId: 302,
      cactiRawTitle: "Beta - Main",
      displayAlias: null,
      description: null,
      source: "SYNCED",
      targetSlaPercent: 99.9,
      isActive: true,
      createdAt: baseTime,
      updatedAt: baseTime,
    });

    harness.seedAlert({
      id: "alert_1",
      circuitId: "cir_1",
      customerId: "cust_1",
      alertType: "LINK_DOWN" as AlertType,
      status: "RESOLVED" as AlertStatus,
      startedAt: new Date("2026-11-05T02:00:00Z"),
      triggeredAt: new Date("2026-11-05T02:06:00Z"),
      resolvedAt: new Date("2026-11-05T03:00:00Z"), // 60 minutes
      message: "Link down 1h",
      excludedFromSla: false,
      slaExclusionReason: null,
      createdAt: baseTime,
      updatedAt: baseTime,
    });

    const now = new Date("2026-12-11T03:00:00Z");

    // Anti-IDOR: customer 1 cannot request customer 2's circuit
    await expect(
      getCustomerMonthlySla(
        { customerId: "cust_1", month: "2026-11", circuitId: "cir_2", now },
        harness.db
      )
    ).rejects.toThrow("CIRCUIT_NOT_FOUND");

    // Initial customer SLA report has 3600s downtime
    const beforeExclusion = await getCustomerMonthlySla(
      { customerId: "cust_1", month: "2026-11", now },
      harness.db
    );
    expect(beforeExclusion.reports).toHaveLength(1);
    expect(beforeExclusion.reports[0]?.label).toBe("Alpha Primary");
    expect(beforeExclusion.reports[0]?.customerName).toBe("PT Alpha Network");
    expect(beforeExclusion.reports[0]?.totalDowntimeSeconds).toBe(3600);

    // Admin excludes alert_1 -> downtime becomes 0s, excludedMinutes becomes 60
    const updatedAlert = await setAlertSlaExclusion(
      "alert_1",
      { excludedFromSla: true, slaExclusionReason: "Power maintenance customer" },
      harness.db
    );
    expect(updatedAlert.excludedFromSla).toBe(true);
    expect(updatedAlert.slaExclusionReason).toBe("Power maintenance customer");

    await expect(
      setAlertSlaExclusion("missing_alert", { excludedFromSla: true }, harness.db)
    ).rejects.toThrow("ALERT_NOT_FOUND");

    // Admin adds manual DOWNTIME event for 30 minutes
    const createdManual = await createManualSlaEvent(
      {
        circuitId: "cir_1",
        eventType: "DOWNTIME",
        startedAt: new Date("2026-11-20T01:00:00Z"),
        endedAt: new Date("2026-11-20T01:30:00Z"),
        reason: "Upstream fiber cut",
        createdByAdminId: "admin_1",
      },
      harness.db
    );
    expect(createdManual.customerId).toBe("cust_1");
    expect(createdManual.countsTowardSla).toBe(true);

    // Invalid time range rejected
    await expect(
      createManualSlaEvent(
        {
          circuitId: "cir_1",
          eventType: "MAINTENANCE",
          startedAt: new Date("2026-11-20T02:00:00Z"),
          endedAt: new Date("2026-11-20T01:00:00Z"),
          reason: "Invalid window",
          createdByAdminId: "admin_1",
        },
        harness.db
      )
    ).rejects.toThrow("INVALID_TIME_RANGE");

    const maintEvent = await createManualSlaEvent(
      {
        circuitId: "cir_1",
        eventType: "MAINTENANCE",
        startedAt: new Date("2026-11-22T01:00:00Z"),
        endedAt: new Date("2026-11-22T02:00:00Z"),
        reason: "Planned fiber splicing",
        createdByAdminId: "admin_1",
      },
      harness.db
    );
    expect(maintEvent.countsTowardSla).toBe(false);

    await expect(
      createManualSlaEvent(
        {
          circuitId: "missing_circuit",
          eventType: "DOWNTIME",
          startedAt: new Date("2026-11-20T01:00:00Z"),
          endedAt: new Date("2026-11-20T02:00:00Z"),
          reason: "Missing circuit",
          createdByAdminId: "admin_1",
        },
        harness.db
      )
    ).rejects.toThrow("CIRCUIT_NOT_FOUND");

    const afterChanges = await getCustomerMonthlySla(
      { customerId: "cust_1", month: "2026-11", now },
      harness.db
    );
    expect(afterChanges.reports[0]?.totalDowntimeSeconds).toBe(1800);
    expect(afterChanges.reports[0]?.excludedMinutes).toBe(120);

    // Admin query across all customers vs filtered by customerId
    const adminAll = await getAdminMonthlySla({ month: "2026-11", now }, harness.db);
    expect(adminAll.reports).toHaveLength(2);

    const adminFiltered = await getAdminMonthlySla(
      { month: "2026-11", customerId: "cust_2", now },
      harness.db
    );
    expect(adminFiltered.reports).toHaveLength(1);
    expect(adminFiltered.reports[0]?.label).toBe("Beta - Main");
    expect(adminFiltered.reports[0]?.slaPercent).toBe(100);
  });
});
