import type {
  AlertStatus,
  AlertType,
  CircuitAlert,
  CircuitSource,
  CircuitThreshold,
  CustomerCircuit,
  CustomerProfile,
  PrismaClient,
  ThresholdState,
} from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CactiClient, CactiCsvSample } from "@/services/cacti/types";
import {
  evaluateCircuitSamples,
  serializeAlertDto,
  serializeThresholdDto,
} from "@/services/monitoring/evaluator";
import {
  listAdminAlerts,
  listCustomerAlerts,
  runMonitoringPass,
} from "@/services/monitoring/service";
import {
  type CircuitLinkDownNotificationPayload,
  type CircuitRecoveredNotificationPayload,
  notificationHooks,
} from "@/services/notifications/hooks";
import { startMonitorWorker } from "../../../scripts/monitor-worker";

interface MonitoringStore {
  customers: Map<string, CustomerProfile>;
  circuits: Map<string, CustomerCircuit>;
  thresholds: Map<string, CircuitThreshold>;
  alerts: Map<string, CircuitAlert>;
}

function createInMemoryMonitoringDb() {
  const store: MonitoringStore = {
    customers: new Map(),
    circuits: new Map(),
    thresholds: new Map(),
    alerts: new Map(),
  };

  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const attachCircuit = (
    circuit: CustomerCircuit,
    include?: { customer?: boolean; threshold?: boolean }
  ) => {
    const out: Record<string, unknown> = { ...circuit };
    if (include?.customer) {
      const customer = store.customers.get(circuit.customerId) ?? null;
      out.customer = customer ? { ...customer } : null;
    }
    if (include?.threshold) {
      let found: CircuitThreshold | null = null;
      for (const th of store.thresholds.values()) {
        if (th.circuitId === circuit.id) {
          found = { ...th };
          break;
        }
      }
      out.threshold = found;
    }
    return out;
  };

  const attachAlert = (
    alert: CircuitAlert,
    include?: {
      customer?: boolean;
      circuit?: boolean | { include?: { threshold?: boolean } };
    }
  ) => {
    const out: Record<string, unknown> = { ...alert };
    if (include?.customer) {
      const customer = store.customers.get(alert.customerId) ?? null;
      out.customer = customer ? { ...customer } : null;
    }
    if (include?.circuit) {
      const circuit = store.circuits.get(alert.circuitId) ?? null;
      if (!circuit) {
        out.circuit = null;
      } else {
        const includeThreshold =
          typeof include.circuit === "object" &&
          Boolean(include.circuit.include?.threshold);
        out.circuit = attachCircuit(circuit, { threshold: includeThreshold });
      }
    }
    return out;
  };

  const db = {
    customerCircuit: {
      findMany: vi.fn(
        async (args?: {
          where?: Record<string, unknown>;
          include?: { customer?: boolean; threshold?: boolean };
        }) => {
          return Array.from(store.circuits.values())
            .filter((c) => {
              if (!args?.where) return true;
              if (
                args.where.isActive !== undefined &&
                c.isActive !== args.where.isActive
              ) {
                return false;
              }
              return true;
            })
            .map((c) => attachCircuit(c, args?.include));
        }
      ),
    },
    circuitThreshold: {
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id?: string; circuitId?: string };
          data: Partial<CircuitThreshold>;
        }) => {
          for (const [id, th] of store.thresholds.entries()) {
            if (
              (where.id && th.id === where.id) ||
              (where.circuitId && th.circuitId === where.circuitId)
            ) {
              const updated: CircuitThreshold = {
                ...th,
                ...data,
                updatedAt: new Date(),
              };
              store.thresholds.set(id, updated);
              return { ...updated };
            }
          }
          throw new Error("Threshold not found");
        }
      ),
    },
    circuitAlert: {
      findFirst: vi.fn(
        async (args?: {
          where?: {
            circuitId?: string;
            customerId?: string;
            alertType?: AlertType;
            status?: AlertStatus;
          };
        }) => {
          const matches = Array.from(store.alerts.values())
            .filter((a) => {
              if (args?.where?.circuitId && a.circuitId !== args.where.circuitId) {
                return false;
              }
              if (args?.where?.customerId && a.customerId !== args.where.customerId) {
                return false;
              }
              if (args?.where?.alertType && a.alertType !== args.where.alertType) {
                return false;
              }
              if (args?.where?.status && a.status !== args.where.status) {
                return false;
              }
              return true;
            })
            .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime());
          return matches[0] ? { ...matches[0] } : null;
        }
      ),
      findMany: vi.fn(
        async (args?: {
          where?: {
            customerId?: string;
            circuitId?: string;
            status?: AlertStatus;
          };
          include?: {
            customer?: boolean;
            circuit?: boolean | { include?: { threshold?: boolean } };
          };
          take?: number;
        }) => {
          let rows = Array.from(store.alerts.values()).filter((a) => {
            if (args?.where?.customerId && a.customerId !== args.where.customerId) {
              return false;
            }
            if (args?.where?.circuitId && a.circuitId !== args.where.circuitId) {
              return false;
            }
            if (args?.where?.status && a.status !== args.where.status) {
              return false;
            }
            return true;
          });
          rows.sort((a, b) => {
            if (a.status !== b.status) {
              return a.status.localeCompare(b.status);
            }
            return b.startedAt.getTime() - a.startedAt.getTime();
          });
          if (args?.take !== undefined) {
            rows = rows.slice(0, args.take);
          }
          return rows.map((row) => attachAlert(row, args?.include));
        }
      ),
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            circuitId: string;
            customerId: string;
            alertType: AlertType;
            status?: AlertStatus;
            startedAt: Date;
            triggeredAt?: Date;
            resolvedAt?: Date | null;
            message: string;
            excludedFromSla?: boolean;
            slaExclusionReason?: string | null;
          };
        }) => {
          const now = new Date();
          const created: CircuitAlert = {
            id: nextId("alt"),
            circuitId: data.circuitId,
            customerId: data.customerId,
            alertType: data.alertType,
            status: data.status ?? "ACTIVE",
            startedAt: data.startedAt,
            triggeredAt: data.triggeredAt ?? now,
            resolvedAt: data.resolvedAt ?? null,
            message: data.message,
            excludedFromSla: data.excludedFromSla ?? false,
            slaExclusionReason: data.slaExclusionReason ?? null,
            createdAt: now,
            updatedAt: now,
          };
          store.alerts.set(created.id, created);
          return { ...created };
        }
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<CircuitAlert>;
        }) => {
          const existing = store.alerts.get(where.id);
          if (!existing) {
            throw new Error("Alert not found");
          }
          const updated: CircuitAlert = {
            ...existing,
            ...data,
            updatedAt: new Date(),
          };
          store.alerts.set(where.id, updated);
          return { ...updated };
        }
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where?: {
            circuitId?: string;
            alertType?: AlertType;
            status?: AlertStatus;
          };
          data: Partial<CircuitAlert>;
        }) => {
          let count = 0;
          for (const [id, alert] of store.alerts.entries()) {
            if (where?.circuitId && alert.circuitId !== where.circuitId) continue;
            if (where?.alertType && alert.alertType !== where.alertType) continue;
            if (where?.status && alert.status !== where.status) continue;
            store.alerts.set(id, {
              ...alert,
              ...data,
              updatedAt: new Date(),
            });
            count += 1;
          }
          return { count };
        }
      ),
    },
    $transaction: vi.fn(async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
      const thresholdSnapshot = new Map(
        Array.from(store.thresholds.entries(), ([k, v]) => [k, { ...v }])
      );
      const alertSnapshot = new Map(
        Array.from(store.alerts.entries(), ([k, v]) => [k, { ...v }])
      );
      try {
        return await fn(db);
      } catch (error) {
        store.thresholds.clear();
        for (const [k, v] of thresholdSnapshot.entries()) {
          store.thresholds.set(k, v);
        }
        store.alerts.clear();
        for (const [k, v] of alertSnapshot.entries()) {
          store.alerts.set(k, v);
        }
        throw error;
      }
    }),
    _store: store,
  };

  const seedCircuit = (params: {
    customerId: string;
    cactiUsername: string;
    circuitId: string;
    cactiGraphId: number;
    displayAlias?: string | null;
    minTrafficBps?: bigint;
    minDownSeconds?: number;
    enabled?: boolean;
    customerActive?: boolean;
    circuitActive?: boolean;
    currentState?: ThresholdState;
  }) => {
    const now = new Date("2026-12-10T00:00:00Z");
    if (!store.customers.has(params.customerId)) {
      store.customers.set(params.customerId, {
        id: params.customerId,
        cactiUsername: params.cactiUsername,
        companyName: `Company ${params.cactiUsername}`,
        picName: "PIC NOC",
        picPhone: "+6281111111",
        isActive: params.customerActive ?? true,
        lastSyncedAt: now,
        createdAt: now,
        updatedAt: now,
      });
    }
    store.circuits.set(params.circuitId, {
      id: params.circuitId,
      customerId: params.customerId,
      cactiGraphId: params.cactiGraphId,
      cactiRawTitle: `Graph ${params.cactiGraphId}`,
      displayAlias: params.displayAlias ?? null,
      description: null,
      source: "SYNCED" as CircuitSource,
      targetSlaPercent: 99.5,
      isActive: params.circuitActive ?? true,
      createdAt: now,
      updatedAt: now,
    });
    store.thresholds.set(`thr_${params.circuitId}`, {
      id: `thr_${params.circuitId}`,
      circuitId: params.circuitId,
      enabled: params.enabled ?? true,
      minTrafficBps: params.minTrafficBps ?? 0n,
      minDownSeconds: params.minDownSeconds ?? 300,
      maxTrafficBps: null,
      currentState: params.currentState ?? "UNKNOWN",
      downSince: null,
      lastSampleAt: null,
      lastInboundBps: null,
      lastOutboundBps: null,
      lastCheckedAt: null,
      updatedAt: now,
    });
  };

  return {
    db: db as unknown as PrismaClient & { _store: MonitoringStore },
    seedCircuit,
    store,
  };
}

function sampleAt(
  offsetSeconds: number,
  inboundBps: number | null,
  outboundBps: number | null
): CactiCsvSample {
  return {
    timestamp: new Date(Date.UTC(2026, 11, 11, 4, 0, 0) + offsetSeconds * 1000),
    inboundBps,
    outboundBps,
  };
}

describe("Traffic Threshold Evaluator & >5-Minute Monitoring Engine", () => {
  const originalHooks = { ...notificationHooks };
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    notificationHooks.onCircuitLinkDown = originalHooks.onCircuitLinkDown;
    notificationHooks.onCircuitRecovered = originalHooks.onCircuitRecovered;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    notificationHooks.onCircuitLinkDown = originalHooks.onCircuitLinkDown;
    notificationHooks.onCircuitRecovered = originalHooks.onCircuitRecovered;
  });

  describe("evaluateCircuitSamples (> 5 minute strict state machine)", () => {
    it("stays SUSPECT with action NONE at 0s, 240s, and exact 300s (<= minDownSeconds)", () => {
      const s0 = sampleAt(0, 0, 0);
      const step0 = evaluateCircuitSamples({
        currentState: "UNKNOWN",
        downSince: null,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        samples: [s0],
      });
      expect(step0.nextState).toBe("SUSPECT");
      expect(step0.downSince).toEqual(s0.timestamp);
      expect(step0.action).toBe("NONE");

      const s240 = sampleAt(240, 0, 0);
      const step240 = evaluateCircuitSamples({
        currentState: step0.nextState,
        downSince: step0.downSince,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        samples: [s240],
      });
      expect(step240.nextState).toBe("SUSPECT");
      expect(step240.downSince).toEqual(s0.timestamp);
      expect(step240.action).toBe("NONE");

      const s300 = sampleAt(300, 0, 0);
      const step300 = evaluateCircuitSamples({
        currentState: step240.nextState,
        downSince: step240.downSince,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        samples: [s300],
      });
      expect(step300.nextState).toBe("SUSPECT");
      expect(step300.downSince).toEqual(s0.timestamp);
      expect(step300.action).toBe("NONE");
    });

    it("transitions to DOWN with OPEN_LINK_DOWN only when down > 300s across >= 2 samples (including NaN/null)", () => {
      const s0 = sampleAt(0, Number.NaN, null);
      const s360 = sampleAt(360, null, 0);

      const res = evaluateCircuitSamples({
        currentState: "UP",
        downSince: null,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        samples: [s0, s360],
      });

      expect(res.nextState).toBe("DOWN");
      expect(res.downSince).toEqual(s0.timestamp);
      expect(res.action).toBe("OPEN_LINK_DOWN");
      expect(res.alertStartedAt).toEqual(s0.timestamp);
      expect(res.lastInboundBps).toBeNull();
      expect(res.lastOutboundBps).toBe(0n);
    });

    it("does not jump straight to DOWN from a single repeated sample or after an intervening normal sample", () => {
      const s0 = sampleAt(0, 0, 0);
      const single = evaluateCircuitSamples({
        currentState: "SUSPECT",
        downSince: s0.timestamp,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        samples: [s0],
      });
      expect(single.nextState).toBe("SUSPECT");
      expect(single.action).toBe("NONE");

      const recoveredMidway = evaluateCircuitSamples({
        currentState: "SUSPECT",
        downSince: s0.timestamp,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        samples: [sampleAt(180, 1250000, 500000), sampleAt(360, 0, 0)],
      });
      expect(recoveredMidway.nextState).toBe("SUSPECT");
      expect(recoveredMidway.downSince).toEqual(sampleAt(360, 0, 0).timestamp);
      expect(recoveredMidway.action).toBe("NONE");
    });

    it("recovers to UP with RESOLVE_LINK_DOWN and clears downSince when traffic returns above minTrafficBps", () => {
      const downAt = sampleAt(0, 0, 0).timestamp;
      const recovered = evaluateCircuitSamples({
        currentState: "DOWN",
        downSince: downAt,
        minTrafficBps: 1000n,
        minDownSeconds: 300,
        samples: [sampleAt(420, 15420000.6, 6210000)],
      });

      expect(recovered.nextState).toBe("UP");
      expect(recovered.downSince).toBeNull();
      expect(recovered.action).toBe("RESOLVE_LINK_DOWN");
      expect(recovered.lastInboundBps).toBe(15420001n);
      expect(recovered.lastOutboundBps).toBe(6210000n);
    });

    it("resolves prior incident and opens a new alert on batch DOWN -> UP -> DOWN relapse without stranding threshold in DOWN", () => {
      const priorDownAt = sampleAt(-600, 0, 0).timestamp;
      const upAt = sampleAt(60, 5000000, 2000000);
      const relapse0 = sampleAt(120, 0, 0);
      const relapse360 = sampleAt(480, 0, 0);

      const res = evaluateCircuitSamples({
        currentState: "DOWN",
        downSince: priorDownAt,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        hasActiveAlert: true,
        samples: [upAt, relapse0, relapse360],
      });

      expect(res.nextState).toBe("DOWN");
      expect(res.downSince).toEqual(relapse0.timestamp);
      expect(res.action).toBe("RESOLVE_AND_OPEN_LINK_DOWN");
      expect(res.resolveExistingAlert).toBe(true);
      expect(res.resolvedAt).toEqual(upAt.timestamp);
      expect(res.openNewAlert).toBe(true);
      expect(res.alertStartedAt).toEqual(relapse0.timestamp);
    });

    it("returns action NONE with no false recovery when UP batch flaps DOWN -> UP within one window", () => {
      const res = evaluateCircuitSamples({
        currentState: "UP",
        downSince: null,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        hasActiveAlert: false,
        samples: [
          sampleAt(0, 0, 0),
          sampleAt(360, 0, 0),
          sampleAt(420, 8000000, 3000000),
        ],
      });

      expect(res.nextState).toBe("UP");
      expect(res.downSince).toBeNull();
      expect(res.action).toBe("NONE");
      expect(res.resolveExistingAlert).toBe(false);
      expect(res.openNewAlert).toBe(false);
    });

    it("self-heals by emitting OPEN_LINK_DOWN when currentState is DOWN without an active alert", () => {
      const downAt = sampleAt(0, 0, 0).timestamp;
      const res = evaluateCircuitSamples({
        currentState: "DOWN",
        downSince: downAt,
        minTrafficBps: 0n,
        minDownSeconds: 300,
        hasActiveAlert: false,
        samples: [sampleAt(420, 0, 0)],
      });

      expect(res.nextState).toBe("DOWN");
      expect(res.action).toBe("OPEN_LINK_DOWN");
      expect(res.openNewAlert).toBe(true);
      expect(res.alertStartedAt).toEqual(downAt);
    });
  });

  describe("BigInt DTO serialization", () => {
    it("serializes all BigInt fields in serializeThresholdDto and serializeAlertDto so JSON.stringify never throws", () => {
      const now = new Date("2026-12-11T04:10:00Z");
      const rawThreshold: CircuitThreshold = {
        id: "thr_1",
        circuitId: "cir_1",
        enabled: true,
        minTrafficBps: 100000n,
        minDownSeconds: 300,
        maxTrafficBps: 100000000n,
        currentState: "DOWN",
        downSince: now,
        lastSampleAt: now,
        lastInboundBps: 0n,
        lastOutboundBps: 500n,
        lastCheckedAt: now,
        updatedAt: now,
      };

      const thresholdDto = serializeThresholdDto(rawThreshold);
      expect(thresholdDto.minTrafficBps).toBe(100000);
      expect(thresholdDto.maxTrafficBps).toBe(100000000);
      expect(thresholdDto.lastInboundBps).toBe(0);
      expect(thresholdDto.lastOutboundBps).toBe(500);
      expect(() => JSON.stringify(thresholdDto)).not.toThrow();

      const alertDto = serializeAlertDto({
        id: "alt_1",
        circuitId: "cir_1",
        customerId: "cust_1",
        alertType: "LINK_DOWN",
        status: "ACTIVE",
        startedAt: now,
        triggeredAt: now,
        resolvedAt: null,
        message: "Link down > 300s",
        excludedFromSla: false,
        slaExclusionReason: null,
        createdAt: now,
        updatedAt: now,
        circuit: {
          id: "cir_1",
          customerId: "cust_1",
          cactiGraphId: 101,
          cactiRawTitle: "Core-BDG - PT Nusantara",
          displayAlias: "Metro-E Bandung",
          description: null,
          source: "SYNCED",
          targetSlaPercent: 99.5,
          isActive: true,
          createdAt: now,
          updatedAt: now,
          threshold: rawThreshold,
        },
      });

      expect(alertDto.circuit?.threshold?.minTrafficBps).toBe(100000);
      expect(alertDto.circuit?.displayName).toBe("Metro-E Bandung");
      expect(() => JSON.stringify(alertDto)).not.toThrow();
    });
  });

  describe("runMonitoringPass & alert queries", () => {
    it("skips cleanly without throwing when CACTI_SERVICE_USERNAME or CACTI_SERVICE_PASSWORD is unset", async () => {
      delete process.env.CACTI_SERVICE_USERNAME;
      delete process.env.CACTI_SERVICE_PASSWORD;
      const { db } = createInMemoryMonitoringDb();

      const result = await runMonitoringPass({ db });
      expect(result).toEqual({
        checked: 0,
        openedAlerts: 0,
        resolvedAlerts: 0,
        skippedReason: "CACTI_SERVICE_NOT_CONFIGURED",
      });
    });

    it("logs in once per pass, opens LINK_DOWN after >300s across >=2 samples, fires hooks safely, and resolves on recovery", async () => {
      process.env.CACTI_SERVICE_USERNAME = "svc_monitor";
      process.env.CACTI_SERVICE_PASSWORD = "svc_secret_password";

      const { db, seedCircuit, store } = createInMemoryMonitoringDb();
      seedCircuit({
        customerId: "cust_a",
        cactiUsername: "pt_nusantara",
        circuitId: "cir_a1",
        cactiGraphId: 101,
        displayAlias: "Metro-E Nusantara",
      });
      seedCircuit({
        customerId: "cust_b",
        cactiUsername: "pt_beta",
        circuitId: "cir_b1",
        cactiGraphId: 202,
      });

      const onDownSpy = vi.fn(
        async (_payload: CircuitLinkDownNotificationPayload) => {
          throw new Error("Webhook timeout");
        }
      );
      const onRecoveredSpy = vi.fn(
        async (_payload: CircuitRecoveredNotificationPayload) => undefined
      );
      notificationHooks.onCircuitLinkDown = onDownSpy;
      notificationHooks.onCircuitRecovered = onRecoveredSpy;

      const samplesByGraph = new Map<number, CactiCsvSample[]>();
      let expireNextFetch = false;

      const mockCactiClient: CactiClient = {
        login: vi.fn(async () => ({
          status: "OK" as const,
          cookieHeader: "Cacti=pass-session",
        })),
        fetchAllowedGraphs: vi.fn(async () => ({ status: "OK" as const, graphs: [] })),
        fetchGraphImage: vi.fn(async () => ({
          status: "OK" as const,
          contentType: "image/png",
          data: new Uint8Array(),
        })),
        fetchGraphCsv: vi.fn(async (_cookie, graphId) => {
          if (expireNextFetch) {
            expireNextFetch = false;
            return { status: "SESSION_EXPIRED" as const };
          }
          return {
            status: "OK" as const,
            csv: "",
            samples: samplesByGraph.get(graphId) ?? [],
          };
        }),
        checkHealth: vi.fn(async () => ({
          reachable: true,
          statusCode: 200,
          latencyMs: 10,
          baseUrl: "http://cacti.local",
        })),
      };

      // Pass 1 (t = 0s): cir_a1 goes down (1 sample), cir_b1 is normal
      samplesByGraph.set(101, [sampleAt(0, 0, 0)]);
      samplesByGraph.set(202, [sampleAt(0, 5000000, 2000000)]);
      const pass1 = await runMonitoringPass({
        db,
        cactiClient: mockCactiClient,
        now: sampleAt(0, 0, 0).timestamp,
      });
      expect(pass1).toEqual({ checked: 2, openedAlerts: 0, resolvedAlerts: 0 });
      expect(mockCactiClient.login).toHaveBeenCalledTimes(1);
      expect(store.thresholds.get("thr_cir_a1")?.currentState).toBe("SUSPECT");
      expect(store.thresholds.get("thr_cir_b1")?.currentState).toBe("UP");

      // Pass 2 (t = 300s): exact 300s stays SUSPECT, no alert opened
      samplesByGraph.set(101, [sampleAt(0, 0, 0), sampleAt(300, Number.NaN, Number.NaN)]);
      samplesByGraph.set(202, [sampleAt(300, 4800000, 1900000)]);
      const pass2 = await runMonitoringPass({
        db,
        cactiClient: mockCactiClient,
        now: sampleAt(300, 0, 0).timestamp,
      });
      expect(pass2).toEqual({ checked: 2, openedAlerts: 0, resolvedAlerts: 0 });
      expect(store.thresholds.get("thr_cir_a1")?.currentState).toBe("SUSPECT");
      expect(store.alerts.size).toBe(0);

      // Pass 3 (t = 360s): > 300s -> DOWN + opens LINK_DOWN alert + survives hook failure
      samplesByGraph.set(101, [
        sampleAt(0, 0, 0),
        sampleAt(300, Number.NaN, Number.NaN),
        sampleAt(360, 0, 0),
      ]);
      samplesByGraph.set(202, [sampleAt(360, 4900000, 1800000)]);
      const pass3 = await runMonitoringPass({
        db,
        cactiClient: mockCactiClient,
        now: sampleAt(360, 0, 0).timestamp,
      });
      expect(pass3).toEqual({ checked: 2, openedAlerts: 1, resolvedAlerts: 0 });
      expect(store.thresholds.get("thr_cir_a1")?.currentState).toBe("DOWN");
      expect(onDownSpy).toHaveBeenCalledTimes(1);
      expect(onDownSpy.mock.calls[0]?.[0]).toMatchObject({
        circuitId: "cir_a1",
        customerId: "cust_a",
        cactiGraphId: 101,
        displayName: "Metro-E Nusantara",
      });

      // Anti-IDOR alert listing + JSON serialization
      const custAAlerts = await listCustomerAlerts("cust_a", { db });
      const custBAlerts = await listCustomerAlerts("cust_b", { db });
      const adminAlerts = await listAdminAlerts({ db });
      expect(custAAlerts).toHaveLength(1);
      expect(custAAlerts[0].status).toBe("ACTIVE");
      expect(custBAlerts).toHaveLength(0);
      expect(adminAlerts).toHaveLength(1);
      expect(() => JSON.stringify(adminAlerts)).not.toThrow();

      // Pass 4 (t = 420s): session expires once during fetch, refreshes cleanly, traffic recovers -> RESOLVED
      expireNextFetch = true;
      samplesByGraph.set(101, [sampleAt(420, 12000000, 4000000)]);
      samplesByGraph.set(202, [sampleAt(420, 5000000, 2000000)]);
      const pass4 = await runMonitoringPass({
        db,
        cactiClient: mockCactiClient,
        now: sampleAt(420, 0, 0).timestamp,
      });
      expect(pass4).toEqual({ checked: 2, openedAlerts: 0, resolvedAlerts: 1 });
      expect(store.thresholds.get("thr_cir_a1")?.currentState).toBe("UP");
      expect(store.thresholds.get("thr_cir_a1")?.downSince).toBeNull();
      const resolved = Array.from(store.alerts.values())[0];
      expect(resolved.status).toBe("RESOLVED");
      expect(resolved.resolvedAt).toEqual(sampleAt(420, 0, 0).timestamp);
      expect(onRecoveredSpy).toHaveBeenCalledTimes(1);
    });

    it("handles Cacti login failure, upstream CSV outage, and disabled thresholds safely without duplicate alerts", async () => {
      process.env.CACTI_SERVICE_USERNAME = "svc_monitor";
      process.env.CACTI_SERVICE_PASSWORD = "svc_secret_password";

      const { db, seedCircuit, store } = createInMemoryMonitoringDb();
      seedCircuit({
        customerId: "cust_a",
        cactiUsername: "pt_nusantara",
        circuitId: "cir_enabled",
        cactiGraphId: 101,
        currentState: "UP",
      });
      seedCircuit({
        customerId: "cust_a",
        cactiUsername: "pt_nusantara",
        circuitId: "cir_disabled",
        cactiGraphId: 102,
        enabled: false,
      });

      const failingLoginClient: CactiClient = {
        login: vi.fn(async () => ({
          status: "INVALID_CREDENTIALS" as const,
          message: "Bad creds",
        })),
        fetchAllowedGraphs: vi.fn(async () => ({ status: "OK" as const, graphs: [] })),
        fetchGraphImage: vi.fn(async () => ({
          status: "OK" as const,
          contentType: "image/png",
          data: new Uint8Array(),
        })),
        fetchGraphCsv: vi.fn(async () => ({
          status: "UPSTREAM_UNAVAILABLE" as const,
          message: "Timeout",
        })),
        checkHealth: vi.fn(async () => ({
          reachable: false,
          statusCode: null,
          latencyMs: 10,
          baseUrl: "http://cacti.local",
        })),
      };

      const loginFailed = await runMonitoringPass({
        db,
        cactiClient: failingLoginClient,
      });
      expect(loginFailed).toEqual({
        checked: 0,
        openedAlerts: 0,
        resolvedAlerts: 0,
        skippedReason: "CACTI_SERVICE_LOGIN_FAILED",
      });

      const unavailableClient: CactiClient = {
        ...failingLoginClient,
        login: vi.fn(async () => ({
          status: "OK" as const,
          cookieHeader: "Cacti=ok",
        })),
      };
      const upstreamDown = await runMonitoringPass({
        db,
        cactiClient: unavailableClient,
      });
      expect(upstreamDown).toEqual({
        checked: 0,
        openedAlerts: 0,
        resolvedAlerts: 0,
      });
      expect(unavailableClient.fetchGraphCsv).toHaveBeenCalledTimes(1);
      expect(store.thresholds.get("thr_cir_enabled")?.currentState).toBe("UP");
    });

    it("runs monitor-worker loop, logs summary without credentials, and stops gracefully", async () => {
      const logs: string[] = [];
      const disconnectDb = vi.fn(async () => undefined);
      let passCount = 0;

      let worker: ReturnType<typeof startMonitorWorker>;
      worker = startMonitorWorker({
        intervalSeconds: 60,
        runPass: async () => {
          passCount += 1;
          setTimeout(() => {
            void worker.stop();
          }, 0);
          return {
            checked: 0,
            openedAlerts: 0,
            resolvedAlerts: 0,
            skippedReason: "CACTI_SERVICE_NOT_CONFIGURED",
          };
        },
        disconnectDb,
        log: (msg) => logs.push(msg),
      });

      await worker.done;
      expect(passCount).toBe(1);
      expect(disconnectDb).toHaveBeenCalledTimes(1);
      expect(logs.some((line) => line.includes("CACTI_SERVICE_NOT_CONFIGURED"))).toBe(true);
      expect(logs.some((line) => line.includes("Stopped gracefully"))).toBe(true);
      expect(logs.join("\n")).not.toContain("svc_secret_password");
    });

    it("resolves old alert and opens new alert on batch DOWN -> UP -> DOWN relapse and ignores transient UP -> DOWN -> UP", async () => {
      process.env.CACTI_SERVICE_USERNAME = "svc_monitor";
      process.env.CACTI_SERVICE_PASSWORD = "svc_secret_password";

      const { db, seedCircuit, store } = createInMemoryMonitoringDb();
      seedCircuit({
        customerId: "cust_a",
        cactiUsername: "pt_nusantara",
        circuitId: "cir_relapse",
        cactiGraphId: 301,
        currentState: "DOWN",
      });
      seedCircuit({
        customerId: "cust_a",
        cactiUsername: "pt_nusantara",
        circuitId: "cir_transient",
        cactiGraphId: 302,
        currentState: "UP",
      });

      const priorStart = sampleAt(-600, 0, 0).timestamp;
      const thRelapse = store.thresholds.get("thr_cir_relapse")!;
      store.thresholds.set("thr_cir_relapse", {
        ...thRelapse,
        downSince: priorStart,
        lastSampleAt: sampleAt(-300, 0, 0).timestamp,
      });
      store.alerts.set("alt_prior", {
        id: "alt_prior",
        circuitId: "cir_relapse",
        customerId: "cust_a",
        alertType: "LINK_DOWN",
        status: "ACTIVE",
        startedAt: priorStart,
        triggeredAt: sampleAt(-240, 0, 0).timestamp,
        resolvedAt: null,
        message: "Prior link down",
        excludedFromSla: false,
        slaExclusionReason: null,
        createdAt: priorStart,
        updatedAt: priorStart,
      });

      const onDownSpy = vi.fn(
        async (_payload: CircuitLinkDownNotificationPayload) => undefined
      );
      const onRecoveredSpy = vi.fn(
        async (_payload: CircuitRecoveredNotificationPayload) => undefined
      );
      notificationHooks.onCircuitLinkDown = onDownSpy;
      notificationHooks.onCircuitRecovered = onRecoveredSpy;

      const mockClient: CactiClient = {
        login: vi.fn(async () => ({
          status: "OK" as const,
          cookieHeader: "Cacti=ok",
        })),
        fetchAllowedGraphs: vi.fn(async () => ({ status: "OK" as const, graphs: [] })),
        fetchGraphImage: vi.fn(async () => ({
          status: "OK" as const,
          contentType: "image/png",
          data: new Uint8Array(),
        })),
        fetchGraphCsv: vi.fn(async (_cookie, graphId) => {
          if (graphId === 301) {
            return {
              status: "OK" as const,
              csv: "",
              samples: [
                sampleAt(60, 5000000, 2000000),
                sampleAt(120, 0, 0),
                sampleAt(480, 0, 0),
              ],
            };
          }
          return {
            status: "OK" as const,
            csv: "",
            samples: [
              sampleAt(0, 0, 0),
              sampleAt(360, 0, 0),
              sampleAt(420, 5000000, 2000000),
            ],
          };
        }),
        checkHealth: vi.fn(async () => ({
          reachable: true,
          statusCode: 200,
          latencyMs: 10,
          baseUrl: "http://cacti.local",
        })),
      };

      const res = await runMonitoringPass({
        db,
        cactiClient: mockClient,
        now: sampleAt(480, 0, 0).timestamp,
      });

      expect(res).toEqual({ checked: 2, openedAlerts: 1, resolvedAlerts: 1 });
      expect(store.thresholds.get("thr_cir_relapse")?.currentState).toBe("DOWN");
      expect(store.thresholds.get("thr_cir_relapse")?.downSince).toEqual(
        sampleAt(120, 0, 0).timestamp
      );
      expect(store.thresholds.get("thr_cir_transient")?.currentState).toBe("UP");

      const priorAlert = store.alerts.get("alt_prior");
      expect(priorAlert?.status).toBe("RESOLVED");
      expect(priorAlert?.resolvedAt).toEqual(sampleAt(60, 0, 0).timestamp);

      const activeAlerts = Array.from(store.alerts.values()).filter(
        (a) => a.status === "ACTIVE"
      );
      expect(activeAlerts).toHaveLength(1);
      expect(activeAlerts[0].startedAt).toEqual(sampleAt(120, 0, 0).timestamp);
      expect(onRecoveredSpy).toHaveBeenCalledTimes(1);
      expect(onDownSpy).toHaveBeenCalledTimes(1);
    });

    it("rolls back threshold state update via $transaction when alert creation fails", async () => {
      process.env.CACTI_SERVICE_USERNAME = "svc_monitor";
      process.env.CACTI_SERVICE_PASSWORD = "svc_secret_password";

      const { db, seedCircuit, store } = createInMemoryMonitoringDb();
      seedCircuit({
        customerId: "cust_a",
        cactiUsername: "pt_nusantara",
        circuitId: "cir_tx",
        cactiGraphId: 401,
        currentState: "UP",
      });

      const onDownSpy = vi.fn(
        async (_payload: CircuitLinkDownNotificationPayload) => undefined
      );
      notificationHooks.onCircuitLinkDown = onDownSpy;

      (
        db.circuitAlert.create as unknown as ReturnType<typeof vi.fn>
      ).mockRejectedValueOnce(new Error("Transient DB failure"));

      const mockClient: CactiClient = {
        login: vi.fn(async () => ({
          status: "OK" as const,
          cookieHeader: "Cacti=ok",
        })),
        fetchAllowedGraphs: vi.fn(async () => ({ status: "OK" as const, graphs: [] })),
        fetchGraphImage: vi.fn(async () => ({
          status: "OK" as const,
          contentType: "image/png",
          data: new Uint8Array(),
        })),
        fetchGraphCsv: vi.fn(async () => ({
          status: "OK" as const,
          csv: "",
          samples: [sampleAt(0, 0, 0), sampleAt(360, 0, 0)],
        })),
        checkHealth: vi.fn(async () => ({
          reachable: true,
          statusCode: 200,
          latencyMs: 10,
          baseUrl: "http://cacti.local",
        })),
      };

      await expect(
        runMonitoringPass({
          db,
          cactiClient: mockClient,
          now: sampleAt(360, 0, 0).timestamp,
        })
      ).rejects.toThrow("Transient DB failure");

      expect(store.thresholds.get("thr_cir_tx")?.currentState).toBe("UP");
      expect(store.thresholds.get("thr_cir_tx")?.downSince).toBeNull();
      expect(store.alerts.size).toBe(0);
      expect(onDownSpy).not.toHaveBeenCalled();
    });
  });
});
