import type {
  CircuitAlert,
  CustomerCircuit,
  CustomerProfile,
  PrismaClient,
  SlaEventType,
  SlaManualEvent,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { assertCustomerOwnsCircuit } from "@/services/customers/service";
import {
  calculateCircuitMonthlySla,
  type CircuitMonthlySlaReport,
  resolveWibMonthWindow,
  type WibMonthWindow,
} from "./calculator";

const idSchema = z.string().trim().min(1);
const monthSchema = z.string().trim().min(1);

const customerMonthlySlaSchema = z.object({
  customerId: idSchema,
  month: monthSchema,
  circuitId: idSchema.optional(),
  now: z.date().optional(),
});

const adminMonthlySlaSchema = z.object({
  month: monthSchema,
  customerId: idSchema.optional(),
  now: z.date().optional(),
});

const setAlertExclusionSchema = z.object({
  excludedFromSla: z.boolean(),
  slaExclusionReason: z.string().trim().max(500).nullable().optional(),
});

const createManualSlaEventSchema = z.object({
  circuitId: idSchema,
  eventType: z.enum(["DOWNTIME", "MAINTENANCE"]),
  startedAt: z.coerce.date(),
  endedAt: z.coerce.date(),
  countsTowardSla: z.boolean().optional(),
  reason: z.string().trim().min(1).max(500),
  createdByAdminId: idSchema,
});

export interface MonthlySlaReportResult {
  month: string;
  windowStart: Date;
  windowEnd: Date;
  totalWindowSeconds: number;
  reports: CircuitMonthlySlaReport[];
}

export interface CreateManualSlaEventInput {
  circuitId: string;
  eventType: SlaEventType;
  startedAt: Date | string;
  endedAt: Date | string;
  countsTowardSla?: boolean;
  reason: string;
  createdByAdminId: string;
}

type CircuitWithCustomer = CustomerCircuit & {
  customer?: CustomerProfile | null;
};

function isPrismaNotFoundError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: string }).code === "P2025"
  );
}

function resolveCircuitLabel(circuit: CustomerCircuit): string {
  return circuit.displayAlias?.trim() || circuit.cactiRawTitle;
}

function resolveCustomerName(
  customer: CustomerProfile | null | undefined
): string | null {
  if (!customer) {
    return null;
  }
  return customer.companyName?.trim() || customer.cactiUsername;
}

async function buildReportsForCircuits(
  circuits: ReadonlyArray<CircuitWithCustomer>,
  window: WibMonthWindow,
  db: PrismaClient
): Promise<CircuitMonthlySlaReport[]> {
  if (circuits.length === 0) {
    return [];
  }

  const circuitIds = circuits.map((circuit) => circuit.id);

  const [alerts, manualEvents] = await Promise.all([
    db.circuitAlert.findMany({
      where: {
        circuitId: { in: circuitIds },
        alertType: "LINK_DOWN",
        startedAt: { lte: window.windowEnd },
        OR: [{ resolvedAt: null }, { resolvedAt: { gte: window.windowStart } }],
      },
      orderBy: [{ startedAt: "asc" }],
    }),
    db.slaManualEvent.findMany({
      where: {
        circuitId: { in: circuitIds },
        startedAt: { lte: window.windowEnd },
        endedAt: { gte: window.windowStart },
      },
      orderBy: [{ startedAt: "asc" }],
    }),
  ]);

  const alertsByCircuit = new Map<string, CircuitAlert[]>();
  for (const alert of alerts) {
    const existing = alertsByCircuit.get(alert.circuitId);
    if (existing) {
      existing.push(alert);
    } else {
      alertsByCircuit.set(alert.circuitId, [alert]);
    }
  }

  const manualByCircuit = new Map<string, SlaManualEvent[]>();
  for (const event of manualEvents) {
    const existing = manualByCircuit.get(event.circuitId);
    if (existing) {
      existing.push(event);
    } else {
      manualByCircuit.set(event.circuitId, [event]);
    }
  }

  return circuits.map((circuit) =>
    calculateCircuitMonthlySla({
      circuit: {
        id: circuit.id,
        customerId: circuit.customerId,
        customerName: resolveCustomerName(circuit.customer),
        label: resolveCircuitLabel(circuit),
        cactiGraphId: circuit.cactiGraphId,
        targetSlaPercent: circuit.targetSlaPercent,
        createdAt: circuit.createdAt,
      },
      window,
      alerts: alertsByCircuit.get(circuit.id) ?? [],
      manualEvents: manualByCircuit.get(circuit.id) ?? [],
    })
  );
}

/**
 * Computes monthly SLA reports for an authenticated customer's active circuits.
 * Enforces anti-IDOR circuit ownership when circuitId is supplied.
 */
export async function getCustomerMonthlySla(
  params: {
    customerId: string;
    month: string;
    circuitId?: string;
    now?: Date;
  },
  db: PrismaClient = prisma
): Promise<MonthlySlaReportResult> {
  const parsed = customerMonthlySlaSchema.parse(params);
  const window = resolveWibMonthWindow(parsed.month, parsed.now);

  if (parsed.circuitId !== undefined) {
    await assertCustomerOwnsCircuit(parsed.customerId, parsed.circuitId, db);
  }

  const circuits = (await db.customerCircuit.findMany({
    where: {
      customerId: parsed.customerId,
      isActive: true,
      ...(parsed.circuitId ? { id: parsed.circuitId } : {}),
    },
    include: {
      customer: true,
    },
    orderBy: [{ createdAt: "asc" }, { cactiGraphId: "asc" }],
  })) as CircuitWithCustomer[];

  const reports = await buildReportsForCircuits(circuits, window, db);

  return {
    month: window.month,
    windowStart: window.windowStart,
    windowEnd: window.windowEnd,
    totalWindowSeconds: Math.round(window.totalWindowMs / 1000),
    reports,
  };
}

/**
 * Computes monthly SLA reports across all active corporate circuits for Admin NOC,
 * optionally filtered to a single customerId.
 */
export async function getAdminMonthlySla(
  params: {
    month: string;
    customerId?: string;
    now?: Date;
  },
  db: PrismaClient = prisma
): Promise<MonthlySlaReportResult> {
  const parsed = adminMonthlySlaSchema.parse(params);
  const window = resolveWibMonthWindow(parsed.month, parsed.now);

  const allCircuits = (await db.customerCircuit.findMany({
    where: {
      isActive: true,
      ...(parsed.customerId ? { customerId: parsed.customerId } : {}),
    },
    include: {
      customer: true,
    },
    orderBy: [{ createdAt: "asc" }, { cactiGraphId: "asc" }],
  })) as CircuitWithCustomer[];

  const activeCircuits = allCircuits.filter(
    (circuit) => circuit.customer?.isActive !== false
  );

  const reports = await buildReportsForCircuits(activeCircuits, window, db);

  return {
    month: window.month,
    windowStart: window.windowStart,
    windowEnd: window.windowEnd,
    totalWindowSeconds: Math.round(window.totalWindowMs / 1000),
    reports,
  };
}

/**
 * Toggles SLA exclusion and optional reason on a CircuitAlert from Admin NOC.
 */
export async function setAlertSlaExclusion(
  alertId: string,
  input: { excludedFromSla: boolean; slaExclusionReason?: string | null },
  db: PrismaClient = prisma
): Promise<CircuitAlert> {
  const validAlertId = idSchema.parse(alertId);
  const parsed = setAlertExclusionSchema.parse(input);

  const slaExclusionReason = parsed.excludedFromSla
    ? parsed.slaExclusionReason?.trim() || null
    : null;

  try {
    return await db.circuitAlert.update({
      where: { id: validAlertId },
      data: {
        excludedFromSla: parsed.excludedFromSla,
        slaExclusionReason,
      },
    });
  } catch (error) {
    if (isPrismaNotFoundError(error)) {
      throw new Error("ALERT_NOT_FOUND");
    }
    throw error;
  }
}

/**
 * Creates a manual NOC SLA event (DOWNTIME or MAINTENANCE) anchored to an existing circuit.
 */
export async function createManualSlaEvent(
  input: CreateManualSlaEventInput,
  db: PrismaClient = prisma
): Promise<SlaManualEvent> {
  const parsed = createManualSlaEventSchema.parse(input);

  if (parsed.endedAt.getTime() <= parsed.startedAt.getTime()) {
    throw new Error("INVALID_TIME_RANGE");
  }

  const circuit = await db.customerCircuit.findUnique({
    where: { id: parsed.circuitId },
  });
  if (!circuit) {
    throw new Error("CIRCUIT_NOT_FOUND");
  }

  const countsTowardSla =
    parsed.eventType === "MAINTENANCE"
      ? false
      : (parsed.countsTowardSla ?? true);

  return db.slaManualEvent.create({
    data: {
      circuitId: circuit.id,
      customerId: circuit.customerId,
      eventType: parsed.eventType,
      startedAt: parsed.startedAt,
      endedAt: parsed.endedAt,
      countsTowardSla,
      reason: parsed.reason,
      createdByAdminId: parsed.createdByAdminId,
    },
  });
}
