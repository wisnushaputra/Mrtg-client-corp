import type {
  AlertStatus,
  AlertType,
  CircuitAlert,
  CircuitThreshold,
  CustomerCircuit,
  CustomerProfile,
  ThresholdState,
} from "@prisma/client";
import { z } from "zod";
import type { CactiCsvSample } from "@/services/cacti/types";
import { serializeBigIntValue } from "@/services/customers/service";

export type EvaluationAction =
  | "NONE"
  | "OPEN_LINK_DOWN"
  | "RESOLVE_LINK_DOWN"
  | "RESOLVE_AND_OPEN_LINK_DOWN";

export interface EvaluateCircuitSamplesInput {
  currentState: ThresholdState;
  downSince: Date | null;
  minTrafficBps: bigint | number;
  minDownSeconds: number;
  samples: CactiCsvSample[];
  hasActiveAlert?: boolean;
}

export interface EvaluateCircuitSamplesResult {
  nextState: ThresholdState;
  downSince: Date | null;
  lastSampleAt: Date | null;
  lastInboundBps: bigint | null;
  lastOutboundBps: bigint | null;
  action: EvaluationAction;
  resolveExistingAlert: boolean;
  resolvedAt: Date | null;
  openNewAlert: boolean;
  alertStartedAt: Date | null;
  consecutiveDownCount: number;
}

export interface ThresholdDto {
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

export interface AlertCircuitSummaryDto {
  id: string;
  customerId: string;
  cactiGraphId: number;
  cactiRawTitle: string;
  displayAlias: string | null;
  displayName: string;
  description: string | null;
  targetSlaPercent: number;
  isActive: boolean;
  threshold?: ThresholdDto | null;
}

export interface AlertCustomerSummaryDto {
  id: string;
  cactiUsername: string;
  companyName: string | null;
  picName: string | null;
  picPhone: string | null;
}

export interface AlertDto {
  id: string;
  circuitId: string;
  customerId: string;
  alertType: AlertType;
  status: AlertStatus;
  startedAt: Date;
  triggeredAt: Date;
  resolvedAt: Date | null;
  message: string;
  excludedFromSla: boolean;
  slaExclusionReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  circuit?: AlertCircuitSummaryDto | null;
  customer?: AlertCustomerSummaryDto | null;
}

export type AlertWithRelations = CircuitAlert & {
  circuit?: (CustomerCircuit & { threshold?: CircuitThreshold | null }) | null;
  customer?: CustomerProfile | null;
};

const minDownSecondsSchema = z.number().int().nonnegative();

function toNullableBigInt(value: number | null): bigint | null {
  if (value === null || !Number.isFinite(value)) {
    return null;
  }
  return BigInt(Math.round(value));
}

function isSampleDown(
  sample: CactiCsvSample,
  minTrafficBps: bigint | number
): boolean {
  const minBps = Number(minTrafficBps);
  const inboundNormal =
    sample.inboundBps !== null &&
    Number.isFinite(sample.inboundBps) &&
    sample.inboundBps > minBps;
  const outboundNormal =
    sample.outboundBps !== null &&
    Number.isFinite(sample.outboundBps) &&
    sample.outboundBps > minBps;
  return !inboundNormal && !outboundNormal;
}

/**
 * Evaluates chronological Cacti CSV samples against the circuit threshold state machine.
 * Transitions to DOWN strictly when traffic stays down for > minDownSeconds across >= 2 samples.
 */
export function evaluateCircuitSamples(
  input: EvaluateCircuitSamplesInput
): EvaluateCircuitSamplesResult {
  const minDownSeconds = minDownSecondsSchema.parse(input.minDownSeconds);
  const initiallyHasActiveAlert =
    input.hasActiveAlert ?? input.currentState === "DOWN";

  if (input.samples.length === 0) {
    const initialCount =
      (input.currentState === "SUSPECT" || input.currentState === "DOWN") &&
      input.downSince !== null
        ? 1
        : 0;
    return {
      nextState: input.currentState,
      downSince: input.downSince ? new Date(input.downSince.getTime()) : null,
      lastSampleAt: null,
      lastInboundBps: null,
      lastOutboundBps: null,
      action: "NONE",
      resolveExistingAlert: false,
      resolvedAt: null,
      openNewAlert: false,
      alertStartedAt: null,
      consecutiveDownCount: initialCount,
    };
  }

  const sortedSamples = [...input.samples].sort(
    (a, b) => a.timestamp.getTime() - b.timestamp.getTime()
  );

  let state: ThresholdState = input.currentState;
  let downSince: Date | null = input.downSince
    ? new Date(input.downSince.getTime())
    : null;
  let consecutiveDownCount =
    (state === "SUSPECT" || state === "DOWN") && downSince !== null ? 1 : 0;
  let hasOpenAlert = initiallyHasActiveAlert;
  let resolveExistingAlert = false;
  let resolvedAt: Date | null = null;
  let openNewAlert = false;
  let alertStartedAt: Date | null = null;

  for (const sample of sortedSamples) {
    const down = isSampleDown(sample, input.minTrafficBps);

    if (!down) {
      if (hasOpenAlert) {
        if (openNewAlert) {
          openNewAlert = false;
          alertStartedAt = null;
          hasOpenAlert = false;
        } else {
          resolveExistingAlert = true;
          resolvedAt = resolvedAt ?? new Date(sample.timestamp.getTime());
          hasOpenAlert = false;
        }
      }
      state = "UP";
      downSince = null;
      consecutiveDownCount = 0;
      continue;
    }

    if (downSince === null) {
      downSince = new Date(sample.timestamp.getTime());
      consecutiveDownCount = 1;
      state = "SUSPECT";
      continue;
    }

    if (sample.timestamp.getTime() > downSince.getTime()) {
      consecutiveDownCount += 1;
    }

    const downSeconds =
      (sample.timestamp.getTime() - downSince.getTime()) / 1000;

    if (consecutiveDownCount >= 2 && downSeconds > minDownSeconds) {
      state = "DOWN";
      if (!hasOpenAlert) {
        hasOpenAlert = true;
        openNewAlert = true;
        alertStartedAt = new Date(downSince.getTime());
      }
    } else if (state !== "DOWN") {
      state = "SUSPECT";
    }
  }

  const latest = sortedSamples[sortedSamples.length - 1];
  const action: EvaluationAction =
    resolveExistingAlert && openNewAlert
      ? "RESOLVE_AND_OPEN_LINK_DOWN"
      : openNewAlert
        ? "OPEN_LINK_DOWN"
        : resolveExistingAlert
          ? "RESOLVE_LINK_DOWN"
          : "NONE";

  return {
    nextState: state,
    downSince,
    lastSampleAt: new Date(latest.timestamp.getTime()),
    lastInboundBps: toNullableBigInt(latest.inboundBps),
    lastOutboundBps: toNullableBigInt(latest.outboundBps),
    action,
    resolveExistingAlert,
    resolvedAt,
    openNewAlert,
    alertStartedAt,
    consecutiveDownCount,
  };
}

/**
 * Converts a Prisma CircuitThreshold record into a JSON-safe DTO (no raw BigInt fields).
 */
export function serializeThresholdDto(threshold: CircuitThreshold): ThresholdDto {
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

/**
 * Converts a CircuitAlert (with optional nested circuit/threshold/customer) into a JSON-safe DTO.
 */
export function serializeAlertDto(alert: AlertWithRelations): AlertDto {
  const circuitDto: AlertCircuitSummaryDto | null | undefined =
    alert.circuit === undefined
      ? undefined
      : alert.circuit === null
        ? null
        : {
            id: alert.circuit.id,
            customerId: alert.circuit.customerId,
            cactiGraphId: alert.circuit.cactiGraphId,
            cactiRawTitle: alert.circuit.cactiRawTitle,
            displayAlias: alert.circuit.displayAlias,
            displayName:
              alert.circuit.displayAlias?.trim() || alert.circuit.cactiRawTitle,
            description: alert.circuit.description,
            targetSlaPercent: alert.circuit.targetSlaPercent,
            isActive: alert.circuit.isActive,
            ...(alert.circuit.threshold !== undefined
              ? {
                  threshold: alert.circuit.threshold
                    ? serializeThresholdDto(alert.circuit.threshold)
                    : null,
                }
              : {}),
          };

  const customerDto: AlertCustomerSummaryDto | null | undefined =
    alert.customer === undefined
      ? undefined
      : alert.customer === null
        ? null
        : {
            id: alert.customer.id,
            cactiUsername: alert.customer.cactiUsername,
            companyName: alert.customer.companyName,
            picName: alert.customer.picName,
            picPhone: alert.customer.picPhone,
          };

  return {
    id: alert.id,
    circuitId: alert.circuitId,
    customerId: alert.customerId,
    alertType: alert.alertType,
    status: alert.status,
    startedAt: alert.startedAt,
    triggeredAt: alert.triggeredAt,
    resolvedAt: alert.resolvedAt,
    message: alert.message,
    excludedFromSla: alert.excludedFromSla,
    slaExclusionReason: alert.slaExclusionReason,
    createdAt: alert.createdAt,
    updatedAt: alert.updatedAt,
    ...(circuitDto !== undefined ? { circuit: circuitDto } : {}),
    ...(customerDto !== undefined ? { customer: customerDto } : {}),
  };
}
