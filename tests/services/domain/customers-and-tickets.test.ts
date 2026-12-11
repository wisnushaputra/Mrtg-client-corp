import type {
  CircuitSource,
  CircuitThreshold,
  CustomerCircuit,
  CustomerProfile,
  PrismaClient,
  ReplyAuthorRole,
  ThresholdState,
  Ticket,
  TicketCategory,
  TicketPriority,
  TicketReply,
  TicketStatus,
} from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertCustomerOwnsCircuit,
  listCustomerCircuits,
  listCustomersForAdmin,
  syncCustomerFromCacti,
  updateCircuitById,
  updateCustomerProfile,
  upsertManualCircuit,
} from "@/services/customers/service";
import { notificationHooks } from "@/services/notifications/hooks";
import {
  addAdminTicketReply,
  createCustomerTicket,
  getCustomerTicketDetail,
  listAdminTickets,
  listCustomerTickets,
  updateAdminTicketStatus,
} from "@/services/tickets/service";

interface InMemoryStore {
  customers: Map<string, CustomerProfile>;
  circuits: Map<string, CustomerCircuit>;
  thresholds: Map<string, CircuitThreshold>;
  tickets: Map<string, Ticket>;
  replies: Map<string, TicketReply>;
}

function createPrismaError(code: string, message: string): Error & { code: string } {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
}

function matchesWhereValue(actual: unknown, filter: unknown): boolean {
  if (filter === undefined) {
    return true;
  }
  if (filter !== null && typeof filter === "object" && !Array.isArray(filter) && !(filter instanceof Date)) {
    const obj = filter as Record<string, unknown>;
    if ("notIn" in obj && Array.isArray(obj.notIn)) {
      return !obj.notIn.includes(actual);
    }
    if ("in" in obj && Array.isArray(obj.in)) {
      return obj.in.includes(actual);
    }
    if ("startsWith" in obj && typeof obj.startsWith === "string") {
      return typeof actual === "string" && actual.startsWith(obj.startsWith);
    }
    if ("contains" in obj && typeof obj.contains === "string") {
      if (typeof actual !== "string") return false;
      if (obj.mode === "insensitive") {
        return actual.toLowerCase().includes(obj.contains.toLowerCase());
      }
      return actual.includes(obj.contains);
    }
  }
  return actual === filter;
}

function matchesRecord(record: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) {
    return true;
  }
  for (const [key, value] of Object.entries(where)) {
    if (value === undefined) continue;
    if (key === "OR" && Array.isArray(value)) {
      const anyMatched = value.some((subWhere) =>
        matchesRecord(record, subWhere as Record<string, unknown>)
      );
      if (!anyMatched) return false;
      continue;
    }
    if (!matchesWhereValue(record[key], value)) {
      return false;
    }
  }
  return true;
}

function createInMemoryDomainDb() {
  const store: InMemoryStore = {
    customers: new Map(),
    circuits: new Map(),
    thresholds: new Map(),
    tickets: new Map(),
    replies: new Map(),
  };

  let seq = 1;
  let tick = 1700000000000;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;
  const nextDate = () => new Date((tick += 1000));

  const attachCircuitRelations = (
    circuit: CustomerCircuit,
    include?: { threshold?: boolean }
  ) => {
    const out: CustomerCircuit & { threshold?: CircuitThreshold | null } = { ...circuit };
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

  const attachTicketRelations = (
    ticket: Ticket,
    include?: {
      customer?: boolean;
      circuit?: boolean;
      replies?: boolean | { orderBy?: unknown };
    }
  ) => {
    const out: Record<string, unknown> = { ...ticket };
    if (include?.customer) {
      const customer = store.customers.get(ticket.customerId) ?? null;
      out.customer = customer ? { ...customer } : null;
    }
    if (include?.circuit) {
      const circuit = ticket.circuitId ? store.circuits.get(ticket.circuitId) ?? null : null;
      out.circuit = circuit ? { ...circuit } : null;
    }
    if (include?.replies) {
      const replies = Array.from(store.replies.values())
        .filter((r) => r.ticketId === ticket.id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .map((r) => ({ ...r }));
      out.replies = replies;
    }
    return out;
  };

  const db = {
    customerProfile: {
      findUnique: vi.fn(async ({ where }: { where: { id?: string; cactiUsername?: string } }) => {
        for (const c of store.customers.values()) {
          if (where.id && c.id === where.id) return { ...c };
          if (where.cactiUsername && c.cactiUsername === where.cactiUsername) return { ...c };
        }
        return null;
      }),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { cactiUsername: string };
          create: Partial<CustomerProfile> & { cactiUsername: string };
          update: Partial<CustomerProfile>;
        }) => {
          for (const existing of store.customers.values()) {
            if (existing.cactiUsername === where.cactiUsername) {
              const updated: CustomerProfile = {
                ...existing,
                ...update,
                updatedAt: nextDate(),
              };
              store.customers.set(existing.id, updated);
              return { ...updated };
            }
          }
          const now = nextDate();
          const created: CustomerProfile = {
            id: nextId("cust"),
            cactiUsername: create.cactiUsername,
            companyName: create.companyName ?? null,
            picName: create.picName ?? null,
            picPhone: create.picPhone ?? null,
            isActive: create.isActive ?? true,
            lastSyncedAt: create.lastSyncedAt ?? null,
            createdAt: now,
            updatedAt: now,
          };
          store.customers.set(created.id, created);
          return { ...created };
        }
      ),
      findMany: vi.fn(
        async (args?: {
          where?: Record<string, unknown>;
          include?: {
            circuits?: boolean | { include?: { threshold?: boolean }; orderBy?: unknown };
            _count?: { select?: { circuits?: boolean; tickets?: boolean } };
          };
        }) => {
          const matched = Array.from(store.customers.values())
            .filter((c) => matchesRecord(c as unknown as Record<string, unknown>, args?.where))
            .sort((a, b) => a.cactiUsername.localeCompare(b.cactiUsername));

          return matched.map((c) => {
            const row: Record<string, unknown> = { ...c };
            if (args?.include?.circuits) {
              const includeThreshold =
                typeof args.include.circuits === "object" &&
                Boolean(args.include.circuits.include?.threshold);
              row.circuits = Array.from(store.circuits.values())
                .filter((cir) => cir.customerId === c.id)
                .sort((a, b) => a.cactiGraphId - b.cactiGraphId)
                .map((cir) => attachCircuitRelations(cir, { threshold: includeThreshold }));
            }
            if (args?.include?._count?.select) {
              const select = args.include._count.select;
              const counts: Record<string, number> = {};
              if (select.circuits) {
                counts.circuits = Array.from(store.circuits.values()).filter(
                  (cir) => cir.customerId === c.id
                ).length;
              }
              if (select.tickets) {
                counts.tickets = Array.from(store.tickets.values()).filter(
                  (t) => t.customerId === c.id
                ).length;
              }
              row._count = counts;
            }
            return row;
          });
        }
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: Partial<CustomerProfile>;
        }) => {
          const existing = store.customers.get(where.id);
          if (!existing) {
            throw createPrismaError("P2025", "Customer not found");
          }
          const updated: CustomerProfile = {
            ...existing,
            ...data,
            updatedAt: nextDate(),
          };
          store.customers.set(where.id, updated);
          return { ...updated };
        }
      ),
    },

    customerCircuit: {
      findMany: vi.fn(
        async (args?: {
          where?: Record<string, unknown>;
          include?: { threshold?: boolean };
        }) => {
          return Array.from(store.circuits.values())
            .filter((c) => matchesRecord(c as unknown as Record<string, unknown>, args?.where))
            .sort((a, b) => a.cactiGraphId - b.cactiGraphId)
            .map((c) => attachCircuitRelations(c, args?.include));
        }
      ),
      findFirst: vi.fn(
        async (args?: {
          where?: Record<string, unknown>;
          include?: { threshold?: boolean };
        }) => {
          for (const c of store.circuits.values()) {
            if (matchesRecord(c as unknown as Record<string, unknown>, args?.where)) {
              return attachCircuitRelations(c, args?.include);
            }
          }
          return null;
        }
      ),
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { id?: string; customerId_cactiGraphId?: { customerId: string; cactiGraphId: number } };
          include?: { threshold?: boolean };
        }) => {
          for (const c of store.circuits.values()) {
            if (where.id && c.id === where.id) {
              return attachCircuitRelations(c, include);
            }
            if (
              where.customerId_cactiGraphId &&
              c.customerId === where.customerId_cactiGraphId.customerId &&
              c.cactiGraphId === where.customerId_cactiGraphId.cactiGraphId
            ) {
              return attachCircuitRelations(c, include);
            }
          }
          return null;
        }
      ),
      create: vi.fn(
        async ({
          data,
          include,
        }: {
          data: {
            customerId: string;
            cactiGraphId: number;
            cactiRawTitle: string;
            displayAlias?: string | null;
            description?: string | null;
            source?: CircuitSource;
            targetSlaPercent?: number;
            isActive?: boolean;
          };
          include?: { threshold?: boolean };
        }) => {
          for (const existing of store.circuits.values()) {
            if (
              existing.customerId === data.customerId &&
              existing.cactiGraphId === data.cactiGraphId
            ) {
              throw createPrismaError("P2002", "Duplicate circuit");
            }
          }
          const now = nextDate();
          const created: CustomerCircuit = {
            id: nextId("cir"),
            customerId: data.customerId,
            cactiGraphId: data.cactiGraphId,
            cactiRawTitle: data.cactiRawTitle,
            displayAlias: data.displayAlias ?? null,
            description: data.description ?? null,
            source: data.source ?? "SYNCED",
            targetSlaPercent: data.targetSlaPercent ?? 99.5,
            isActive: data.isActive ?? true,
            createdAt: now,
            updatedAt: now,
          };
          store.circuits.set(created.id, created);
          return attachCircuitRelations(created, include);
        }
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
          include,
        }: {
          where: { customerId_cactiGraphId: { customerId: string; cactiGraphId: number } };
          create: {
            customerId: string;
            cactiGraphId: number;
            cactiRawTitle: string;
            displayAlias?: string | null;
            description?: string | null;
            source?: CircuitSource;
            targetSlaPercent?: number;
            isActive?: boolean;
          };
          update: Partial<CustomerCircuit>;
          include?: { threshold?: boolean };
        }) => {
          for (const existing of store.circuits.values()) {
            if (
              existing.customerId === where.customerId_cactiGraphId.customerId &&
              existing.cactiGraphId === where.customerId_cactiGraphId.cactiGraphId
            ) {
              const updated: CustomerCircuit = {
                ...existing,
                ...update,
                updatedAt: nextDate(),
              };
              store.circuits.set(existing.id, updated);
              return attachCircuitRelations(updated, include);
            }
          }
          const now = nextDate();
          const created: CustomerCircuit = {
            id: nextId("cir"),
            customerId: create.customerId,
            cactiGraphId: create.cactiGraphId,
            cactiRawTitle: create.cactiRawTitle,
            displayAlias: create.displayAlias ?? null,
            description: create.description ?? null,
            source: create.source ?? "SYNCED",
            targetSlaPercent: create.targetSlaPercent ?? 99.5,
            isActive: create.isActive ?? true,
            createdAt: now,
            updatedAt: now,
          };
          store.circuits.set(created.id, created);
          return attachCircuitRelations(created, include);
        }
      ),
      update: vi.fn(
        async ({
          where,
          data,
          include,
        }: {
          where: { id: string };
          data: Partial<CustomerCircuit>;
          include?: { threshold?: boolean };
        }) => {
          const existing = store.circuits.get(where.id);
          if (!existing) {
            throw createPrismaError("P2025", "Circuit not found");
          }
          const updated: CustomerCircuit = {
            ...existing,
            ...data,
            updatedAt: nextDate(),
          };
          store.circuits.set(where.id, updated);
          return attachCircuitRelations(updated, include);
        }
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where?: Record<string, unknown>;
          data: Partial<CustomerCircuit>;
        }) => {
          let count = 0;
          for (const [id, c] of store.circuits.entries()) {
            if (matchesRecord(c as unknown as Record<string, unknown>, where)) {
              store.circuits.set(id, { ...c, ...data, updatedAt: nextDate() });
              count += 1;
            }
          }
          return { count };
        }
      ),
    },

    circuitThreshold: {
      findUnique: vi.fn(async ({ where }: { where: { circuitId: string } }) => {
        for (const th of store.thresholds.values()) {
          if (th.circuitId === where.circuitId) return { ...th };
        }
        return null;
      }),
      upsert: vi.fn(
        async ({
          where,
          create,
          update,
        }: {
          where: { circuitId: string };
          create: {
            circuitId: string;
            enabled?: boolean;
            minTrafficBps?: bigint;
            minDownSeconds?: number;
            maxTrafficBps?: bigint | null;
            currentState?: ThresholdState;
          };
          update: Partial<CircuitThreshold>;
        }) => {
          for (const existing of store.thresholds.values()) {
            if (existing.circuitId === where.circuitId) {
              const updated: CircuitThreshold = {
                ...existing,
                ...update,
                updatedAt: nextDate(),
              };
              store.thresholds.set(existing.id, updated);
              return { ...updated };
            }
          }
          const created: CircuitThreshold = {
            id: nextId("thr"),
            circuitId: create.circuitId,
            enabled: create.enabled ?? true,
            minTrafficBps: create.minTrafficBps ?? 0n,
            minDownSeconds: create.minDownSeconds ?? 300,
            maxTrafficBps: create.maxTrafficBps ?? null,
            currentState: create.currentState ?? "UNKNOWN",
            downSince: null,
            lastSampleAt: null,
            lastInboundBps: null,
            lastOutboundBps: null,
            lastCheckedAt: null,
            updatedAt: nextDate(),
          };
          store.thresholds.set(created.id, created);
          return { ...created };
        }
      ),
    },

    ticket: {
      findFirst: vi.fn(
        async (args?: {
          where?: Record<string, unknown>;
          include?: { customer?: boolean; circuit?: boolean; replies?: boolean };
        }) => {
          const all = Array.from(store.tickets.values())
            .filter((t) => matchesRecord(t as unknown as Record<string, unknown>, args?.where))
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
          const first = all[0];
          return first ? attachTicketRelations(first, args?.include) : null;
        }
      ),
      findUnique: vi.fn(
        async ({
          where,
          include,
        }: {
          where: { id?: string; ticketCode?: string };
          include?: { customer?: boolean; circuit?: boolean; replies?: boolean };
        }) => {
          for (const t of store.tickets.values()) {
            if ((where.id && t.id === where.id) || (where.ticketCode && t.ticketCode === where.ticketCode)) {
              return attachTicketRelations(t, include);
            }
          }
          return null;
        }
      ),
      findMany: vi.fn(
        async (args?: {
          where?: Record<string, unknown>;
          include?: { customer?: boolean; circuit?: boolean; replies?: boolean };
        }) => {
          return Array.from(store.tickets.values())
            .filter((t) => matchesRecord(t as unknown as Record<string, unknown>, args?.where))
            .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
            .map((t) => attachTicketRelations(t, args?.include));
        }
      ),
      create: vi.fn(
        async ({
          data,
          include,
        }: {
          data: {
            ticketCode: string;
            customerId: string;
            circuitId?: string | null;
            category: TicketCategory;
            priority?: TicketPriority;
            status?: TicketStatus;
            subject: string;
            description: string;
            picContact: string;
          };
          include?: { customer?: boolean; circuit?: boolean; replies?: boolean };
        }) => {
          for (const existing of store.tickets.values()) {
            if (existing.ticketCode === data.ticketCode) {
              throw createPrismaError("P2002", "Duplicate ticketCode");
            }
          }
          const now = nextDate();
          const created: Ticket = {
            id: nextId("tkt"),
            ticketCode: data.ticketCode,
            customerId: data.customerId,
            circuitId: data.circuitId ?? null,
            category: data.category,
            priority: data.priority ?? "NORMAL",
            status: data.status ?? "OPEN",
            subject: data.subject,
            description: data.description,
            picContact: data.picContact,
            createdAt: now,
            updatedAt: now,
            resolvedAt: null,
          };
          store.tickets.set(created.id, created);
          return attachTicketRelations(created, include);
        }
      ),
      update: vi.fn(
        async ({
          where,
          data,
          include,
        }: {
          where: { id: string };
          data: Partial<Ticket>;
          include?: { customer?: boolean; circuit?: boolean; replies?: boolean };
        }) => {
          const existing = store.tickets.get(where.id);
          if (!existing) {
            throw createPrismaError("P2025", "Ticket not found");
          }
          const updated: Ticket = {
            ...existing,
            ...data,
            updatedAt: nextDate(),
          };
          store.tickets.set(where.id, updated);
          return attachTicketRelations(updated, include);
        }
      ),
    },

    ticketReply: {
      create: vi.fn(
        async ({
          data,
        }: {
          data: {
            ticketId: string;
            authorRole: ReplyAuthorRole;
            authorName: string;
            message: string;
          };
        }) => {
          const created: TicketReply = {
            id: nextId("rep"),
            ticketId: data.ticketId,
            authorRole: data.authorRole,
            authorName: data.authorName,
            message: data.message,
            createdAt: nextDate(),
          };
          store.replies.set(created.id, created);
          return { ...created };
        }
      ),
    },

    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(db)),
    _store: store,
  };

  return db as unknown as PrismaClient & { _store: InMemoryStore };
}

describe("Customer Sync, Ticket Domain Services, & Notification Hooks", () => {
  const originalHooks = { ...notificationHooks };

  beforeEach(() => {
    vi.clearAllMocks();
    notificationHooks.onTicketCreated = originalHooks.onTicketCreated;
    notificationHooks.onTicketReplied = originalHooks.onTicketReplied;
    notificationHooks.onCircuitLinkDown = originalHooks.onCircuitLinkDown;
    notificationHooks.onCircuitRecovered = originalHooks.onCircuitRecovered;
  });

  afterEach(() => {
    notificationHooks.onTicketCreated = originalHooks.onTicketCreated;
    notificationHooks.onTicketReplied = originalHooks.onTicketReplied;
    notificationHooks.onCircuitLinkDown = originalHooks.onCircuitLinkDown;
    notificationHooks.onCircuitRecovered = originalHooks.onCircuitRecovered;
  });

  describe("Customer Cacti Sync & Circuit Helpers", () => {
    it("creates CustomerProfile, provisions default CircuitThreshold, and returns JSON-safe DTOs without raw BigInt", async () => {
      const db = createInMemoryDomainDb();

      const synced = await syncCustomerFromCacti(
        "pt_nusantara",
        [
          { cactiGraphId: 101, cactiRawTitle: "Core-BDG - PT Nusantara 100Mbps" },
          { cactiGraphId: 102, cactiRawTitle: "Backup-JKT - PT Nusantara 50Mbps" },
        ],
        db
      );

      expect(synced.customer.cactiUsername).toBe("pt_nusantara");
      expect(synced.customer.lastSyncedAt).toBeInstanceOf(Date);
      expect(synced.circuits).toHaveLength(2);
      expect(synced.circuits[0].threshold).toMatchObject({
        enabled: true,
        minTrafficBps: 0,
        minDownSeconds: 300,
        maxTrafficBps: null,
        currentState: "UNKNOWN",
      });

      // Raw threshold in PostgreSQL uses BigInt(0), while DTO is JSON-serializable.
      const storedThresholds = Array.from(db._store.thresholds.values());
      expect(storedThresholds).toHaveLength(2);
      expect(storedThresholds[0].minTrafficBps).toBe(0n);
      expect(() => JSON.stringify(synced)).not.toThrow();
    });

    it("preserves custom displayAlias, deactivates stale SYNCED circuits, and keeps MANUAL_OVERRIDE circuits active", async () => {
      const db = createInMemoryDomainDb();

      const first = await syncCustomerFromCacti(
        "pt_alpha",
        [
          { cactiGraphId: 201, cactiRawTitle: "Graph-201-Initial" },
          { cactiGraphId: 202, cactiRawTitle: "Graph-202-Stale" },
        ],
        db
      );

      const circuit201 = first.circuits.find((c) => c.cactiGraphId === 201)!;
      await updateCircuitById(
        circuit201.id,
        { displayAlias: "Dedicated Metro-E Bandung", targetSlaPercent: 99.9 },
        db
      );

      // Customize threshold to verify re-sync does not clobber admin settings.
      for (const th of db._store.thresholds.values()) {
        if (th.circuitId === circuit201.id) {
          db._store.thresholds.set(th.id, {
            ...th,
            minTrafficBps: 500000n,
            minDownSeconds: 420,
          });
        }
      }

      const manual = await upsertManualCircuit(
        first.customer.id,
        {
          cactiGraphId: 999,
          cactiRawTitle: "Manual Override Link",
          displayAlias: "Primary BGP Override",
        },
        db
      );
      expect(manual.source).toBe("MANUAL_OVERRIDE");

      // Re-sync with 201 updated title and 202 removed (999 absent from Cacti list).
      const second = await syncCustomerFromCacti(
        "pt_alpha",
        [{ cactiGraphId: 201, cactiRawTitle: "Graph-201-Renamed-In-Cacti" }],
        db
      );

      const activeCircuits = await listCustomerCircuits(first.customer.id, db);
      expect(activeCircuits.map((c) => c.cactiGraphId)).toEqual([201, 999]);

      const updated201 = activeCircuits.find((c) => c.cactiGraphId === 201)!;
      expect(updated201.cactiRawTitle).toBe("Graph-201-Renamed-In-Cacti");
      expect(updated201.displayAlias).toBe("Dedicated Metro-E Bandung");
      expect(updated201.threshold?.minTrafficBps).toBe(500000);
      expect(updated201.threshold?.minDownSeconds).toBe(420);

      const stale202 = Array.from(db._store.circuits.values()).find(
        (c) => c.cactiGraphId === 202
      )!;
      expect(stale202.isActive).toBe(false);

      const keptManual = second.circuits.find((c) => c.cactiGraphId === 999);
      expect(keptManual?.isActive).toBe(true);
      expect(keptManual?.source).toBe("MANUAL_OVERRIDE");

      // Empty Cacti graph list deactivates all SYNCED circuits, keeps MANUAL_OVERRIDE active.
      const third = await syncCustomerFromCacti("pt_alpha", [], db);
      expect(third.circuits.map((c) => c.cactiGraphId)).toEqual([999]);

      // Returning graph 201 reactivates it while preserving displayAlias, and deduplicates duplicates.
      const fourth = await syncCustomerFromCacti(
        "pt_alpha",
        [
          { cactiGraphId: 201, cactiRawTitle: "Graph-201-Restored" },
          { cactiGraphId: 201, cactiRawTitle: "Graph-201-Duplicate" },
        ],
        db
      );
      const restored201 = fourth.circuits.find((c) => c.cactiGraphId === 201);
      expect(restored201?.isActive).toBe(true);
      expect(restored201?.cactiRawTitle).toBe("Graph-201-Restored");
      expect(restored201?.displayAlias).toBe("Dedicated Metro-E Bandung");
    });

    it("enforces circuit ownership in assertCustomerOwnsCircuit and supports admin customer helpers", async () => {
      const db = createInMemoryDomainDb();
      const custA = await syncCustomerFromCacti(
        "cust_a",
        [{ cactiGraphId: 10, cactiRawTitle: "Cust A Link" }],
        db
      );
      const custB = await syncCustomerFromCacti(
        "cust_b",
        [{ cactiGraphId: 20, cactiRawTitle: "Cust B Link" }],
        db
      );

      const owned = await assertCustomerOwnsCircuit(
        custA.customer.id,
        custA.circuits[0].id,
        db
      );
      expect(owned.cactiGraphId).toBe(10);

      await expect(
        assertCustomerOwnsCircuit(custA.customer.id, custB.circuits[0].id, db)
      ).rejects.toThrow("CIRCUIT_NOT_FOUND");

      await updateCustomerProfile(
        custA.customer.id,
        { companyName: "PT Alpha Indonesia", picName: "Budi", picPhone: "08123456789" },
        db
      );

      const adminList = await listCustomersForAdmin("alpha", db);
      expect(adminList).toHaveLength(1);
      expect(adminList[0].companyName).toBe("PT Alpha Indonesia");
      expect(adminList[0]._count.circuits).toBe(1);
      expect(() => JSON.stringify(adminList)).not.toThrow();

      await expect(
        updateCustomerProfile("nonexistent", { companyName: "X" }, db)
      ).rejects.toThrow("CUSTOMER_NOT_FOUND");
      await expect(
        updateCircuitById("nonexistent", { displayAlias: "Y" }, db)
      ).rejects.toThrow("CIRCUIT_NOT_FOUND");
    });
  });

  describe("Ticket Domain Services & Notification Hooks", () => {
    it("rejects foreign or inactive circuitId with CIRCUIT_NOT_FOUND when creating ticket", async () => {
      const db = createInMemoryDomainDb();
      const custA = await syncCustomerFromCacti(
        "tkt_a",
        [{ cactiGraphId: 301, cactiRawTitle: "Link A" }],
        db
      );
      const custB = await syncCustomerFromCacti(
        "tkt_b",
        [{ cactiGraphId: 302, cactiRawTitle: "Link B" }],
        db
      );

      await expect(
        createCustomerTicket(
          {
            customerId: custA.customer.id,
            circuitId: custB.circuits[0].id,
            category: "LINK_DOWN",
            priority: "URGENT",
            subject: "Link B down report from A",
            description: "Attempt IDOR against foreign circuit",
            picContact: "0811111111",
          },
          db
        )
      ).rejects.toThrow("CIRCUIT_NOT_FOUND");

      // Deactivate Cust A circuit and ensure ticket creation also rejects inactive circuits.
      await updateCircuitById(custA.circuits[0].id, { isActive: false }, db);
      await expect(
        createCustomerTicket(
          {
            customerId: custA.customer.id,
            circuitId: custA.circuits[0].id,
            category: "LINK_DOWN",
            priority: "NORMAL",
            subject: "Inactive circuit report",
            description: "Trying to open ticket on inactive circuit",
            picContact: "0811111111",
          },
          db
        )
      ).rejects.toThrow("CIRCUIT_NOT_FOUND");
    });

    it("generates TKT-XXXX codes safely and swallows notification hook failures on creation", async () => {
      const db = createInMemoryDomainDb();
      const cust = await syncCustomerFromCacti(
        "tkt_owner",
        [{ cactiGraphId: 401, cactiRawTitle: "Main Fiber 1G" }],
        db
      );

      const hookSpy = vi.fn(async () => {
        throw new Error("WhatsApp gateway timeout");
      });
      notificationHooks.onTicketCreated = hookSpy;

      const firstTicket = await createCustomerTicket(
        {
          customerId: cust.customer.id,
          circuitId: cust.circuits[0].id,
          category: "PACKET_LOSS",
          priority: "URGENT",
          subject: "Packet loss tinggi ke SG",
          description: "Loss 15% sejak pukul 09:00 WIB",
          picContact: "+62812000111",
        },
        db
      );

      expect(firstTicket.ticketCode).toBe("TKT-0001");
      expect(firstTicket.status).toBe("OPEN");
      expect(hookSpy).toHaveBeenCalledTimes(1);
      expect(hookSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          ticketId: firstTicket.id,
          ticketCode: "TKT-0001",
          customerId: cust.customer.id,
        })
      );

      const secondTicket = await createCustomerTicket(
        {
          customerId: cust.customer.id,
          category: "OTHER",
          priority: "NORMAL",
          subject: "Pertanyaan jadwal maintenance",
          description: "Mohon info jadwal maintenance bulan ini",
          picContact: "+62812000111",
        },
        db
      );

      expect(secondTicket.ticketCode).toBe("TKT-0002");

      // Simulate a concurrent P2002 collision on the first attempt and verify retry advances code.
      vi.spyOn(db.ticket, "create").mockRejectedValueOnce(
        createPrismaError("P2002", "Concurrent ticketCode collision")
      );

      const thirdTicket = await createCustomerTicket(
        {
          customerId: cust.customer.id,
          category: "OTHER",
          priority: "NORMAL",
          subject: "Retry after collision",
          description: "Testing unique code retry handling",
          picContact: "+62812000111",
        },
        db
      );
      expect(thirdTicket.ticketCode).toBe("TKT-0004");

      const listOpen = await listCustomerTickets(cust.customer.id, "OPEN", db);
      expect(listOpen).toHaveLength(3);

      const detail = await getCustomerTicketDetail(cust.customer.id, firstTicket.id, db);
      expect(detail.ticketCode).toBe("TKT-0001");

      await expect(
        getCustomerTicketDetail("other_customer", firstTicket.id, db)
      ).rejects.toThrow("TICKET_NOT_FOUND");
    });

    it("updates resolvedAt properly on status transitions and admin replies, and swallows reply hook errors", async () => {
      const db = createInMemoryDomainDb();
      const cust = await syncCustomerFromCacti(
        "tkt_noc",
        [{ cactiGraphId: 501, cactiRawTitle: "Metro-E 500M" }],
        db
      );

      const created = await createCustomerTicket(
        {
          customerId: cust.customer.id,
          circuitId: cust.circuits[0].id,
          category: "LINK_DOWN",
          priority: "URGENT",
          subject: "Link mati total",
          description: "LOS merah di perangkat CPE pelanggan",
          picContact: "081999888777",
        },
        db
      );

      const replyHookSpy = vi.fn(async () => {
        throw new Error("Telegram webhook failed");
      });
      notificationHooks.onTicketReplied = replyHookSpy;

      const resolvedByReply = await addAdminTicketReply(
        created.id,
        "NOC Budi",
        "Kabel FO sudah disambung kembali dan link normal.",
        "RESOLVED",
        db
      );

      expect(resolvedByReply.status).toBe("RESOLVED");
      expect(resolvedByReply.resolvedAt).toBeInstanceOf(Date);
      expect(resolvedByReply.replies).toHaveLength(1);
      expect(resolvedByReply.replies[0]).toMatchObject({
        authorRole: "ADMIN",
        authorName: "NOC Budi",
      });
      expect(replyHookSpy).toHaveBeenCalledTimes(1);

      const reopened = await updateAdminTicketStatus(created.id, "IN_PROGRESS", db);
      expect(reopened.status).toBe("IN_PROGRESS");
      expect(reopened.resolvedAt).toBeNull();

      const resolvedAgain = await updateAdminTicketStatus(created.id, "RESOLVED", db);
      expect(resolvedAgain.status).toBe("RESOLVED");
      expect(resolvedAgain.resolvedAt).toBeInstanceOf(Date);

      const adminTickets = await listAdminTickets("RESOLVED", db);
      expect(adminTickets).toHaveLength(1);
      expect(adminTickets[0].id).toBe(created.id);
    });

    it("provides safe no-op default notification hooks", async () => {
      const now = new Date();
      await expect(
        notificationHooks.onTicketCreated({
          ticketId: "t1",
          ticketCode: "TKT-0001",
          customerId: "c1",
          circuitId: null,
          category: "OTHER",
          priority: "NORMAL",
          subject: "Test",
          picContact: "08123",
          createdAt: now,
        })
      ).resolves.toBeUndefined();

      await expect(
        notificationHooks.onTicketReplied({
          ticketId: "t1",
          ticketCode: "TKT-0001",
          customerId: "c1",
          replyId: "r1",
          authorRole: "ADMIN",
          authorName: "NOC",
          message: "OK",
          status: "OPEN",
          createdAt: now,
        })
      ).resolves.toBeUndefined();

      await expect(
        notificationHooks.onCircuitLinkDown({
          alertId: "a1",
          circuitId: "cir1",
          customerId: "c1",
          cactiGraphId: 101,
          displayName: "Main",
          startedAt: now,
          triggeredAt: now,
          message: "Down",
        })
      ).resolves.toBeUndefined();

      await expect(
        notificationHooks.onCircuitRecovered({
          alertId: "a1",
          circuitId: "cir1",
          customerId: "c1",
          cactiGraphId: 101,
          displayName: "Main",
          startedAt: now,
          resolvedAt: now,
          message: "Up",
        })
      ).resolves.toBeUndefined();
    });
  });
});
