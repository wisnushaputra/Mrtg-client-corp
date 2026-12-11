import type {
  CircuitThreshold,
  CustomerCircuit,
  CustomerProfile,
  PrismaClient,
  ThresholdState,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import type { CactiGraphItem } from "@/services/cacti/types";

const usernameSchema = z.string().trim().min(1);
const idSchema = z.string().trim().min(1);

const cactiGraphItemSchema = z.object({
  cactiGraphId: z.number().int().positive(),
  cactiRawTitle: z.string().trim().min(1),
});

const syncGraphsSchema = z.array(cactiGraphItemSchema);

const updateCustomerProfileSchema = z.object({
  companyName: z.string().trim().max(160).nullable().optional(),
  picName: z.string().trim().max(120).nullable().optional(),
  picPhone: z.string().trim().max(60).nullable().optional(),
  isActive: z.boolean().optional(),
});

const upsertManualCircuitSchema = z.object({
  cactiGraphId: z.number().int().positive(),
  cactiRawTitle: z.string().trim().min(1).max(200).optional(),
  displayAlias: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  targetSlaPercent: z.number().finite().min(0).max(100).optional(),
});

const updateCircuitByIdSchema = z.object({
  displayAlias: z.string().trim().max(160).nullable().optional(),
  description: z.string().trim().max(500).nullable().optional(),
  targetSlaPercent: z.number().finite().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
});

export interface SerializedCircuitThreshold {
  id: string;
  circuitId: string;
  enabled: boolean;
  minTrafficBps: number;
  minDownSeconds: number;
  maxTrafficBps: number | null;
  currentState: ThresholdState;
  downSince: Date | null;
  lastSampleAt: Date | null;
  lastInboundBps: number | null;
  lastOutboundBps: number | null;
  lastCheckedAt: Date | null;
  updatedAt: Date;
}

export interface SerializedCustomerCircuit extends CustomerCircuit {
  threshold: SerializedCircuitThreshold | null;
}

export interface SyncCustomerResult {
  customer: CustomerProfile;
  circuits: SerializedCustomerCircuit[];
}

export interface AdminCustomerListItem extends CustomerProfile {
  circuits: SerializedCustomerCircuit[];
  _count: {
    circuits: number;
    tickets: number;
  };
}

function isPrismaNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2025"
  );
}

/**
 * Converts BigInt bps values into JSON-safe numbers without mutating the source record.
 */
export function serializeBigIntValue(
  value: bigint | number | null | undefined
): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  return Number(value);
}

export function serializeCircuitThreshold(
  threshold: CircuitThreshold | null | undefined
): SerializedCircuitThreshold | null {
  if (!threshold) {
    return null;
  }
  return {
    id: threshold.id,
    circuitId: threshold.circuitId,
    enabled: threshold.enabled,
    minTrafficBps: serializeBigIntValue(threshold.minTrafficBps) ?? 0,
    minDownSeconds: threshold.minDownSeconds,
    maxTrafficBps: serializeBigIntValue(threshold.maxTrafficBps),
    currentState: threshold.currentState,
    downSince: threshold.downSince,
    lastSampleAt: threshold.lastSampleAt,
    lastInboundBps: serializeBigIntValue(threshold.lastInboundBps),
    lastOutboundBps: serializeBigIntValue(threshold.lastOutboundBps),
    lastCheckedAt: threshold.lastCheckedAt,
    updatedAt: threshold.updatedAt,
  };
}

export function serializeCustomerCircuit(
  circuit: CustomerCircuit & { threshold?: CircuitThreshold | null }
): SerializedCustomerCircuit {
  return {
    id: circuit.id,
    customerId: circuit.customerId,
    cactiGraphId: circuit.cactiGraphId,
    cactiRawTitle: circuit.cactiRawTitle,
    displayAlias: circuit.displayAlias,
    description: circuit.description,
    source: circuit.source,
    targetSlaPercent: circuit.targetSlaPercent,
    isActive: circuit.isActive,
    createdAt: circuit.createdAt,
    updatedAt: circuit.updatedAt,
    threshold: serializeCircuitThreshold(circuit.threshold),
  };
}

async function ensureDefaultThreshold(
  circuitId: string,
  db: PrismaClient
): Promise<CircuitThreshold> {
  return db.circuitThreshold.upsert({
    where: { circuitId },
    create: {
      circuitId,
      enabled: true,
      minTrafficBps: 0n,
      minDownSeconds: 300,
    },
    update: {},
  });
}

function deduplicateGraphs(graphs: CactiGraphItem[]): CactiGraphItem[] {
  const seen = new Set<number>();
  const unique: CactiGraphItem[] = [];
  for (const item of graphs) {
    if (!seen.has(item.cactiGraphId)) {
      seen.add(item.cactiGraphId);
      unique.push({
        cactiGraphId: item.cactiGraphId,
        cactiRawTitle: item.cactiRawTitle,
      });
    }
  }
  return unique;
}

/**
 * Upserts a CustomerProfile and synchronizes its Cacti circuits while preserving
 * custom displayAlias values, MANUAL_OVERRIDE circuits, and customized thresholds.
 */
export async function syncCustomerFromCacti(
  username: string,
  graphs: CactiGraphItem[],
  db: PrismaClient = prisma
): Promise<SyncCustomerResult> {
  const cleanUsername = usernameSchema.parse(username);
  const validatedGraphs = deduplicateGraphs(syncGraphsSchema.parse(graphs));
  const now = new Date();

  const customer = await db.customerProfile.upsert({
    where: { cactiUsername: cleanUsername },
    create: {
      cactiUsername: cleanUsername,
      isActive: true,
      lastSyncedAt: now,
    },
    update: {
      lastSyncedAt: now,
    },
  });

  const existingCircuits = await db.customerCircuit.findMany({
    where: { customerId: customer.id },
  });
  const existingByGraphId = new Map(
    existingCircuits.map((circuit) => [circuit.cactiGraphId, circuit])
  );

  for (const graph of validatedGraphs) {
    const existing = existingByGraphId.get(graph.cactiGraphId);
    const circuit = existing
      ? await db.customerCircuit.update({
          where: { id: existing.id },
          data: {
            cactiRawTitle: graph.cactiRawTitle,
            isActive: true,
          },
        })
      : await db.customerCircuit.create({
          data: {
            customerId: customer.id,
            cactiGraphId: graph.cactiGraphId,
            cactiRawTitle: graph.cactiRawTitle,
            source: "SYNCED",
            isActive: true,
          },
        });

    await ensureDefaultThreshold(circuit.id, db);
  }

  const syncedGraphIds = validatedGraphs.map((g) => g.cactiGraphId);
  await db.customerCircuit.updateMany({
    where: {
      customerId: customer.id,
      source: "SYNCED",
      isActive: true,
      ...(syncedGraphIds.length > 0
        ? { cactiGraphId: { notIn: syncedGraphIds } }
        : {}),
    },
    data: {
      isActive: false,
    },
  });

  const circuits = await listCustomerCircuits(customer.id, db);
  return { customer, circuits };
}

/**
 * Lists all active circuits belonging to a customer with JSON-safe serialized thresholds.
 */
export async function listCustomerCircuits(
  customerId: string,
  db: PrismaClient = prisma
): Promise<SerializedCustomerCircuit[]> {
  const validCustomerId = idSchema.parse(customerId);
  const rows = await db.customerCircuit.findMany({
    where: {
      customerId: validCustomerId,
      isActive: true,
    },
    include: {
      threshold: true,
    },
    orderBy: [{ createdAt: "asc" }, { cactiGraphId: "asc" }],
  });

  return rows.map(serializeCustomerCircuit);
}

/**
 * Verifies that an active circuit belongs to the given customer (anti-IDOR guard).
 * Throws Error("CIRCUIT_NOT_FOUND") if missing, inactive, or owned by another customer.
 */
export async function assertCustomerOwnsCircuit(
  customerId: string,
  circuitId: string,
  db: PrismaClient = prisma
): Promise<SerializedCustomerCircuit> {
  const validCustomerId = idSchema.safeParse(customerId);
  const validCircuitId = idSchema.safeParse(circuitId);
  if (!validCustomerId.success || !validCircuitId.success) {
    throw new Error("CIRCUIT_NOT_FOUND");
  }

  const circuit = await db.customerCircuit.findFirst({
    where: {
      id: validCircuitId.data,
      customerId: validCustomerId.data,
      isActive: true,
    },
    include: {
      threshold: true,
    },
  });

  if (!circuit) {
    throw new Error("CIRCUIT_NOT_FOUND");
  }

  return serializeCustomerCircuit(circuit);
}

/**
 * Lists customer profiles for Admin NOC with optional search and serialized circuit summaries.
 */
export async function listCustomersForAdmin(
  search?: string,
  db: PrismaClient = prisma
): Promise<AdminCustomerListItem[]> {
  const term = typeof search === "string" ? search.trim() : "";
  const where = term
    ? {
        OR: [
          { cactiUsername: { contains: term, mode: "insensitive" as const } },
          { companyName: { contains: term, mode: "insensitive" as const } },
          { picName: { contains: term, mode: "insensitive" as const } },
          { picPhone: { contains: term, mode: "insensitive" as const } },
        ],
      }
    : undefined;

  const customers = await db.customerProfile.findMany({
    where,
    include: {
      circuits: {
        include: { threshold: true },
        orderBy: [{ createdAt: "asc" }, { cactiGraphId: "asc" }],
      },
      _count: {
        select: {
          circuits: true,
          tickets: true,
        },
      },
    },
    orderBy: [{ cactiUsername: "asc" }],
  });

  return customers.map((customer) => ({
    id: customer.id,
    cactiUsername: customer.cactiUsername,
    companyName: customer.companyName,
    picName: customer.picName,
    picPhone: customer.picPhone,
    isActive: customer.isActive,
    lastSyncedAt: customer.lastSyncedAt,
    createdAt: customer.createdAt,
    updatedAt: customer.updatedAt,
    circuits: customer.circuits.map(serializeCustomerCircuit),
    _count: {
      circuits: customer._count.circuits,
      tickets: customer._count.tickets,
    },
  }));
}

/**
 * Updates editable CustomerProfile metadata from Admin NOC.
 */
export async function updateCustomerProfile(
  id: string,
  input: {
    companyName?: string | null;
    picName?: string | null;
    picPhone?: string | null;
    isActive?: boolean;
  },
  db: PrismaClient = prisma
): Promise<CustomerProfile> {
  const validId = idSchema.parse(id);
  const parsed = updateCustomerProfileSchema.parse(input);

  const data: Partial<CustomerProfile> = {
    ...(parsed.companyName !== undefined
      ? { companyName: parsed.companyName }
      : {}),
    ...(parsed.picName !== undefined ? { picName: parsed.picName } : {}),
    ...(parsed.picPhone !== undefined ? { picPhone: parsed.picPhone } : {}),
    ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
  };

  try {
    return await db.customerProfile.update({
      where: { id: validId },
      data,
    });
  } catch (error) {
    if (isPrismaNotFoundError(error)) {
      throw new Error("CUSTOMER_NOT_FOUND");
    }
    throw error;
  }
}

/**
 * Creates or overrides a circuit for a customer as MANUAL_OVERRIDE so Cacti sync never disables it.
 */
export async function upsertManualCircuit(
  customerId: string,
  input: {
    cactiGraphId: number;
    cactiRawTitle?: string;
    displayAlias?: string | null;
    description?: string | null;
    targetSlaPercent?: number;
  },
  db: PrismaClient = prisma
): Promise<SerializedCustomerCircuit> {
  const validCustomerId = idSchema.parse(customerId);
  const parsed = upsertManualCircuitSchema.parse(input);

  const customer = await db.customerProfile.findUnique({
    where: { id: validCustomerId },
  });
  if (!customer) {
    throw new Error("CUSTOMER_NOT_FOUND");
  }

  const existing = await db.customerCircuit.findUnique({
    where: {
      customerId_cactiGraphId: {
        customerId: validCustomerId,
        cactiGraphId: parsed.cactiGraphId,
      },
    },
  });

  const resolvedTitle =
    parsed.cactiRawTitle ??
    existing?.cactiRawTitle ??
    `Graph #${parsed.cactiGraphId}`;

  const circuit = await db.customerCircuit.upsert({
    where: {
      customerId_cactiGraphId: {
        customerId: validCustomerId,
        cactiGraphId: parsed.cactiGraphId,
      },
    },
    create: {
      customerId: validCustomerId,
      cactiGraphId: parsed.cactiGraphId,
      cactiRawTitle: resolvedTitle,
      displayAlias: parsed.displayAlias ?? null,
      description: parsed.description ?? null,
      targetSlaPercent: parsed.targetSlaPercent ?? 99.5,
      source: "MANUAL_OVERRIDE",
      isActive: true,
    },
    update: {
      ...(parsed.cactiRawTitle !== undefined
        ? { cactiRawTitle: parsed.cactiRawTitle }
        : {}),
      ...(parsed.displayAlias !== undefined
        ? { displayAlias: parsed.displayAlias }
        : {}),
      ...(parsed.description !== undefined
        ? { description: parsed.description }
        : {}),
      ...(parsed.targetSlaPercent !== undefined
        ? { targetSlaPercent: parsed.targetSlaPercent }
        : {}),
      source: "MANUAL_OVERRIDE",
      isActive: true,
    },
  });

  const threshold = await ensureDefaultThreshold(circuit.id, db);
  return serializeCustomerCircuit({ ...circuit, threshold });
}

/**
 * Updates circuit alias, description, SLA target, or active status by ID for Admin NOC.
 */
export async function updateCircuitById(
  circuitId: string,
  input: {
    displayAlias?: string | null;
    description?: string | null;
    targetSlaPercent?: number;
    isActive?: boolean;
  },
  db: PrismaClient = prisma
): Promise<SerializedCustomerCircuit> {
  const validId = idSchema.parse(circuitId);
  const parsed = updateCircuitByIdSchema.parse(input);

  const data: Partial<CustomerCircuit> = {
    ...(parsed.displayAlias !== undefined
      ? { displayAlias: parsed.displayAlias }
      : {}),
    ...(parsed.description !== undefined
      ? { description: parsed.description }
      : {}),
    ...(parsed.targetSlaPercent !== undefined
      ? { targetSlaPercent: parsed.targetSlaPercent }
      : {}),
    ...(parsed.isActive !== undefined ? { isActive: parsed.isActive } : {}),
  };

  try {
    const updated = await db.customerCircuit.update({
      where: { id: validId },
      data,
      include: { threshold: true },
    });
    return serializeCustomerCircuit(updated);
  } catch (error) {
    if (isPrismaNotFoundError(error)) {
      throw new Error("CIRCUIT_NOT_FOUND");
    }
    throw error;
  }
}
