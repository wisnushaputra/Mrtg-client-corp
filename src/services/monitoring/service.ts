import type {
  AlertStatus,
  CircuitThreshold,
  CustomerCircuit,
  CustomerProfile,
  PrismaClient,
} from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createCactiClient } from "@/services/cacti/client";
import type { CactiClient, CactiCsvResult } from "@/services/cacti/types";
import {
  notificationHooks,
  notifySafely,
} from "@/services/notifications/hooks";
import {
  type AlertDto,
  type AlertWithRelations,
  evaluateCircuitSamples,
  serializeAlertDto,
  serializeThresholdDto,
  type ThresholdDto,
} from "./evaluator";

const DEFAULT_XPORT_WINDOW_SECONDS = 1_800;
const DEFAULT_ALERT_LIMIT = 100;

const idSchema = z.string().trim().min(1);
const alertStatusSchema = z.enum(["ACTIVE", "RESOLVED"]);
const limitSchema = z.number().int().min(1).max(500);

export const updateCircuitThresholdSchema = z
  .object({
    enabled: z.boolean().optional(),
    minTrafficBps: z.number().int().min(0).optional(),
    minDownSeconds: z.number().int().min(60).max(86_400).optional(),
    maxTrafficBps: z.number().int().min(0).nullable().optional(),
  })
  .superRefine((data, ctx) => {
    if (
      data.minTrafficBps !== undefined &&
      data.maxTrafficBps !== undefined &&
      data.maxTrafficBps !== null &&
      data.maxTrafficBps <= data.minTrafficBps
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["maxTrafficBps"],
        message: "maxTrafficBps harus lebih besar dari minTrafficBps.",
      });
    }
  });

export type UpdateCircuitThresholdInput = z.infer<
  typeof updateCircuitThresholdSchema
>;

export interface RunMonitoringPassOptions {
  db?: PrismaClient;
  cactiClient?: CactiClient;
  cookieHeader?: string;
  serviceUsername?: string;
  servicePassword?: string;
  now?: Date;
  windowSeconds?: number;
}

export interface RunMonitoringPassResult {
  checked: number;
  openedAlerts: number;
  resolvedAlerts: number;
  skippedReason?: string;
}

export interface ListCustomerAlertsOptions {
  status?: AlertStatus;
  limit?: number;
  db?: PrismaClient;
}

export interface ListAdminAlertsOptions {
  status?: AlertStatus;
  customerId?: string;
  limit?: number;
  db?: PrismaClient;
}

type CircuitWithThresholdAndCustomer = CustomerCircuit & {
  customer?: CustomerProfile | null;
  threshold?: CircuitThreshold | null;
};

function resolveDisplayName(circuit: CustomerCircuit): string {
  return circuit.displayAlias?.trim() || circuit.cactiRawTitle;
}

function resolveServiceCredentials(options: RunMonitoringPassOptions): {
  username?: string;
  password?: string;
} {
  const username =
    options.serviceUsername?.trim() ||
    process.env.CACTI_SERVICE_USERNAME?.trim() ||
    undefined;
  const password =
    options.servicePassword ||
    process.env.CACTI_SERVICE_PASSWORD ||
    undefined;

  return { username, password };
}

/**
 * Polls Cacti graph_xport.php CSV once per enabled circuit, evaluates the >5-minute
 * link-down threshold state machine, and opens/resolves CircuitAlert records safely.
 */
export async function runMonitoringPass(
  options: RunMonitoringPassOptions = {}
): Promise<RunMonitoringPassResult> {
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  const windowSeconds = options.windowSeconds ?? DEFAULT_XPORT_WINDOW_SECONDS;
  const { username, password } = resolveServiceCredentials(options);

  let activeCookie = options.cookieHeader?.trim() || undefined;
  if (!activeCookie && (!username || !password)) {
    return {
      checked: 0,
      openedAlerts: 0,
      resolvedAlerts: 0,
      skippedReason: "CACTI_SERVICE_NOT_CONFIGURED",
    };
  }

  const allActiveCircuits = (await db.customerCircuit.findMany({
    where: { isActive: true },
    include: {
      customer: true,
      threshold: true,
    },
  })) as CircuitWithThresholdAndCustomer[];

  const enabledCircuits = allActiveCircuits.filter(
    (circuit) =>
      circuit.isActive &&
      circuit.customer?.isActive !== false &&
      circuit.threshold !== null &&
      circuit.threshold !== undefined &&
      circuit.threshold.enabled
  );

  if (enabledCircuits.length === 0) {
    return {
      checked: 0,
      openedAlerts: 0,
      resolvedAlerts: 0,
    };
  }

  const cactiClient = options.cactiClient ?? createCactiClient();

  if (!activeCookie) {
    const loginResult = await cactiClient.login(username!, password!);
    if (loginResult.status !== "OK") {
      return {
        checked: 0,
        openedAlerts: 0,
        resolvedAlerts: 0,
        skippedReason:
          loginResult.status === "INVALID_CREDENTIALS"
            ? "CACTI_SERVICE_LOGIN_FAILED"
            : "CACTI_UNAVAILABLE",
      };
    }
    activeCookie = loginResult.cookieHeader;
  }

  let checked = 0;
  let openedAlerts = 0;
  let resolvedAlerts = 0;
  const nowSeconds = Math.floor(now.getTime() / 1000);

  for (const circuit of enabledCircuits) {
    const threshold = circuit.threshold!;
    let csvResult: CactiCsvResult = await cactiClient.fetchGraphCsv(
      activeCookie,
      circuit.cactiGraphId,
      windowSeconds,
      { nowSeconds }
    );

    if (csvResult.status === "SESSION_EXPIRED") {
      if (!username || !password) {
        return {
          checked,
          openedAlerts,
          resolvedAlerts,
          skippedReason: "CACTI_SESSION_EXPIRED",
        };
      }

      const relogin = await cactiClient.login(username, password);
      if (relogin.status !== "OK") {
        return {
          checked,
          openedAlerts,
          resolvedAlerts,
          skippedReason:
            relogin.status === "INVALID_CREDENTIALS"
              ? "CACTI_SERVICE_LOGIN_FAILED"
              : "CACTI_SESSION_EXPIRED",
        };
      }

      activeCookie = relogin.cookieHeader;
      csvResult = await cactiClient.fetchGraphCsv(
        activeCookie,
        circuit.cactiGraphId,
        windowSeconds,
        { nowSeconds }
      );
    }

    if (csvResult.status !== "OK") {
      continue;
    }

    checked += 1;

    const newSamples = threshold.lastSampleAt
      ? csvResult.samples.filter(
          (sample) =>
            sample.timestamp.getTime() > threshold.lastSampleAt!.getTime()
        )
      : csvResult.samples;

    if (newSamples.length === 0) {
      await db.circuitThreshold.update({
        where: { id: threshold.id },
        data: { lastCheckedAt: now },
      });
      continue;
    }

    const activeAlert = await db.circuitAlert.findFirst({
      where: {
        circuitId: circuit.id,
        alertType: "LINK_DOWN",
        status: "ACTIVE",
      },
      orderBy: { startedAt: "desc" },
    });

    const evaluation = evaluateCircuitSamples({
      currentState: threshold.currentState,
      downSince: threshold.downSince,
      minTrafficBps: threshold.minTrafficBps,
      minDownSeconds: threshold.minDownSeconds,
      samples: newSamples,
      hasActiveAlert: Boolean(activeAlert),
    });

    const displayName = resolveDisplayName(circuit);

    const persistTransition = async (tx: PrismaClient) => {
      await tx.circuitThreshold.update({
        where: { id: threshold.id },
        data: {
          currentState: evaluation.nextState,
          downSince: evaluation.downSince,
          lastSampleAt: evaluation.lastSampleAt,
          lastInboundBps: evaluation.lastInboundBps,
          lastOutboundBps: evaluation.lastOutboundBps,
          lastCheckedAt: now,
        },
      });

      let resolvedAlertRecord = null;
      if (evaluation.resolveExistingAlert && activeAlert) {
        const resolvedAt = evaluation.resolvedAt ?? now;
        resolvedAlertRecord = await tx.circuitAlert.update({
          where: { id: activeAlert.id },
          data: {
            status: "RESOLVED",
            resolvedAt,
          },
        });

        await tx.circuitAlert.updateMany({
          where: {
            circuitId: circuit.id,
            alertType: "LINK_DOWN",
            status: "ACTIVE",
          },
          data: {
            status: "RESOLVED",
            resolvedAt,
          },
        });
      }

      let createdAlertRecord = null;
      if (
        evaluation.openNewAlert &&
        (!activeAlert || evaluation.resolveExistingAlert)
      ) {
        const startedAt =
          evaluation.alertStartedAt ?? evaluation.downSince ?? now;
        const message = `Link ${displayName} terdeteksi down melebihi batas ${threshold.minDownSeconds} detik.`;
        createdAlertRecord = await tx.circuitAlert.create({
          data: {
            circuitId: circuit.id,
            customerId: circuit.customerId,
            alertType: "LINK_DOWN",
            status: "ACTIVE",
            startedAt,
            triggeredAt: now,
            message,
          },
        });
      }

      return { resolvedAlertRecord, createdAlertRecord };
    };

    const { resolvedAlertRecord, createdAlertRecord } =
      typeof db.$transaction === "function"
        ? await db.$transaction((tx) =>
            persistTransition(tx as unknown as PrismaClient)
          )
        : await persistTransition(db);

    if (resolvedAlertRecord) {
      resolvedAlerts += 1;
      await notifySafely(notificationHooks.onCircuitRecovered, {
        alertId: resolvedAlertRecord.id,
        circuitId: circuit.id,
        customerId: circuit.customerId,
        cactiGraphId: circuit.cactiGraphId,
        displayName,
        startedAt: resolvedAlertRecord.startedAt,
        resolvedAt: resolvedAlertRecord.resolvedAt ?? now,
        message: `Link ${displayName} telah pulih dan traffic kembali normal.`,
      });
    }

    if (createdAlertRecord) {
      openedAlerts += 1;
      await notifySafely(notificationHooks.onCircuitLinkDown, {
        alertId: createdAlertRecord.id,
        circuitId: circuit.id,
        customerId: circuit.customerId,
        cactiGraphId: circuit.cactiGraphId,
        displayName,
        startedAt: createdAlertRecord.startedAt,
        triggeredAt: createdAlertRecord.triggeredAt,
        message: createdAlertRecord.message,
      });
    }
  }

  return {
    checked,
    openedAlerts,
    resolvedAlerts,
  };
}

/**
 * Lists alerts belonging strictly to a given customer (anti-IDOR) with JSON-safe DTOs.
 */
export async function listCustomerAlerts(
  customerId: string,
  options: ListCustomerAlertsOptions = {}
): Promise<AlertDto[]> {
  const validCustomerId = idSchema.parse(customerId);
  const validStatus =
    options.status !== undefined
      ? alertStatusSchema.parse(options.status)
      : undefined;
  const limit =
    options.limit !== undefined
      ? limitSchema.parse(options.limit)
      : DEFAULT_ALERT_LIMIT;
  const db = options.db ?? prisma;

  const rows = (await db.circuitAlert.findMany({
    where: {
      customerId: validCustomerId,
      ...(validStatus ? { status: validStatus } : {}),
    },
    include: {
      circuit: {
        include: {
          threshold: true,
        },
      },
    },
    orderBy: [{ status: "asc" }, { startedAt: "desc" }],
    take: limit,
  })) as AlertWithRelations[];

  return rows.map(serializeAlertDto);
}

/**
 * Lists all circuit alerts for Admin NOC with customer and circuit summaries in JSON-safe DTOs.
 */
export async function listAdminAlerts(
  options: ListAdminAlertsOptions = {}
): Promise<AlertDto[]> {
  const validStatus =
    options.status !== undefined
      ? alertStatusSchema.parse(options.status)
      : undefined;
  const validCustomerId =
    options.customerId !== undefined
      ? idSchema.parse(options.customerId)
      : undefined;
  const limit =
    options.limit !== undefined
      ? limitSchema.parse(options.limit)
      : DEFAULT_ALERT_LIMIT;
  const db = options.db ?? prisma;

  const rows = (await db.circuitAlert.findMany({
    where: {
      ...(validStatus ? { status: validStatus } : {}),
      ...(validCustomerId ? { customerId: validCustomerId } : {}),
    },
    include: {
      circuit: {
        include: {
          threshold: true,
        },
      },
      customer: true,
    },
    orderBy: [{ status: "asc" }, { startedAt: "desc" }],
    take: limit,
  })) as AlertWithRelations[];

  return rows.map(serializeAlertDto);
}

/**
 * Updates or initializes a circuit's monitoring threshold config and returns a JSON-safe DTO.
 */
export async function updateCircuitThreshold(
  circuitId: string,
  input: UpdateCircuitThresholdInput,
  options: { db?: PrismaClient } = {}
): Promise<ThresholdDto> {
  const validCircuitId = idSchema.safeParse(circuitId);
  if (!validCircuitId.success) {
    throw new Error("CIRCUIT_NOT_FOUND");
  }

  const parsed = updateCircuitThresholdSchema.parse(input);
  const db = options.db ?? prisma;

  const circuit = await db.customerCircuit.findUnique({
    where: { id: validCircuitId.data },
    include: { threshold: true },
  });

  if (!circuit) {
    throw new Error("CIRCUIT_NOT_FOUND");
  }

  const effectiveMin =
    parsed.minTrafficBps !== undefined
      ? BigInt(parsed.minTrafficBps)
      : (circuit.threshold?.minTrafficBps ?? BigInt(0));
  const effectiveMax =
    parsed.maxTrafficBps !== undefined
      ? parsed.maxTrafficBps === null
        ? null
        : BigInt(parsed.maxTrafficBps)
      : (circuit.threshold?.maxTrafficBps ?? null);

  if (effectiveMax !== null && effectiveMax <= effectiveMin) {
    throw new Error("INVALID_THRESHOLD_RANGE");
  }

  const threshold = await db.circuitThreshold.upsert({
    where: { circuitId: validCircuitId.data },
    create: {
      circuitId: validCircuitId.data,
      enabled: parsed.enabled ?? true,
      minTrafficBps:
        parsed.minTrafficBps !== undefined
          ? BigInt(parsed.minTrafficBps)
          : BigInt(0),
      minDownSeconds: parsed.minDownSeconds ?? 300,
      maxTrafficBps:
        parsed.maxTrafficBps !== undefined
          ? parsed.maxTrafficBps === null
            ? null
            : BigInt(parsed.maxTrafficBps)
          : null,
    },
    update: {
      ...(parsed.enabled !== undefined ? { enabled: parsed.enabled } : {}),
      ...(parsed.minTrafficBps !== undefined
        ? { minTrafficBps: BigInt(parsed.minTrafficBps) }
        : {}),
      ...(parsed.minDownSeconds !== undefined
        ? { minDownSeconds: parsed.minDownSeconds }
        : {}),
      ...(parsed.maxTrafficBps !== undefined
        ? {
            maxTrafficBps:
              parsed.maxTrafficBps === null
                ? null
                : BigInt(parsed.maxTrafficBps),
          }
        : {}),
    },
  });

  return serializeThresholdDto(threshold);
}
