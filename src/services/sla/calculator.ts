export interface WibMonthWindow {
  month: string;
  windowStart: Date;
  windowEnd: Date;
  totalWindowMs: number;
}

export interface TimeInterval {
  startMs: number;
  endMs: number;
}

export interface SlaCircuitInput {
  id: string;
  label: string;
  cactiGraphId: number;
  targetSlaPercent: number;
  createdAt: Date;
  customerId?: string;
  customerName?: string | null;
}

export interface SlaAlertInput {
  id: string;
  alertType?: "LINK_DOWN" | "HIGH_TRAFFIC";
  startedAt: Date;
  resolvedAt: Date | null;
  excludedFromSla: boolean;
  message: string;
  slaExclusionReason?: string | null;
}

export interface SlaManualEventInput {
  id: string;
  eventType: "DOWNTIME" | "MAINTENANCE";
  countsTowardSla: boolean;
  startedAt: Date;
  endedAt: Date;
  reason: string;
}

export interface CircuitSlaInput {
  circuit: SlaCircuitInput;
  window: WibMonthWindow;
  alerts: SlaAlertInput[];
  manualEvents: SlaManualEventInput[];
}

export interface SlaIncidentItem {
  id: string;
  source: "ALERT" | "MANUAL";
  kind: "LINK_DOWN" | "DOWNTIME" | "MAINTENANCE";
  countsTowardSla: boolean;
  excludedFromSla: boolean;
  startedAt: Date;
  endedAt: Date;
  originalStartedAt: Date;
  originalEndedAt: Date | null;
  durationSeconds: number;
  durationMinutes: number;
  message: string;
  exclusionReason: string | null;
}

export interface CircuitMonthlySlaReport {
  month: string;
  windowStart: Date;
  windowEnd: Date;
  totalWindowSeconds: number;
  circuitId: string;
  customerId?: string;
  customerName?: string | null;
  label: string;
  cactiGraphId: number;
  targetSlaPercent: number;
  hasData: boolean;
  slaPercent: number | null;
  meetsTarget: boolean | null;
  totalDowntimeSeconds: number;
  totalDowntimeMinutes: number;
  excludedMinutes: number;
  incidents: SlaIncidentItem[];
}

const MONTH_FORMAT_REGEX = /^(\d{4})-(0[1-9]|1[0-2])$/;

/**
 * Resolves exact Asia/Jakarta (WIB, UTC+7) month window [monthStart, min(nextMonthStart, now)].
 * Rejects malformed months with INVALID_MONTH and future WIB months with FUTURE_MONTH_NOT_ALLOWED.
 */
export function resolveWibMonthWindow(
  month: string,
  now: Date = new Date()
): WibMonthWindow {
  if (typeof month !== "string") {
    throw new Error("INVALID_MONTH");
  }

  const trimmed = month.trim();
  const match = MONTH_FORMAT_REGEX.exec(trimmed);
  if (!match) {
    throw new Error("INVALID_MONTH");
  }

  const year = Number(match[1]);
  const monthNum = Number(match[2]);

  const nextYear = monthNum === 12 ? year + 1 : year;
  const nextMonth = monthNum === 12 ? 1 : monthNum + 1;

  const yearStr = String(year).padStart(4, "0");
  const monthStr = String(monthNum).padStart(2, "0");
  const nextYearStr = String(nextYear).padStart(4, "0");
  const nextMonthStr = String(nextMonth).padStart(2, "0");

  const windowStart = new Date(`${yearStr}-${monthStr}-01T00:00:00+07:00`);
  const nextMonthStart = new Date(`${nextYearStr}-${nextMonthStr}-01T00:00:00+07:00`);

  const nowMs = now.getTime();
  if (!Number.isFinite(nowMs)) {
    throw new Error("INVALID_DATE");
  }

  if (windowStart.getTime() > nowMs) {
    throw new Error("FUTURE_MONTH_NOT_ALLOWED");
  }

  const windowEnd = new Date(Math.min(nextMonthStart.getTime(), nowMs));
  const totalWindowMs = Math.max(0, windowEnd.getTime() - windowStart.getTime());

  return {
    month: trimmed,
    windowStart,
    windowEnd,
    totalWindowMs,
  };
}

/**
 * Sorts and union-merges overlapping or touching intervals without mutating the input array.
 */
export function mergeIntervals(intervals: ReadonlyArray<TimeInterval>): TimeInterval[] {
  const valid = intervals
    .filter(
      (item) =>
        Number.isFinite(item.startMs) &&
        Number.isFinite(item.endMs) &&
        item.endMs > item.startMs
    )
    .map((item) => ({ startMs: item.startMs, endMs: item.endMs }))
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);

  if (valid.length === 0) {
    return [];
  }

  const merged: TimeInterval[] = [valid[0]];
  for (let i = 1; i < valid.length; i += 1) {
    const next = valid[i];
    const current = merged[merged.length - 1];
    if (next.startMs <= current.endMs) {
      merged[merged.length - 1] = {
        startMs: current.startMs,
        endMs: Math.max(current.endMs, next.endMs),
      };
    } else {
      merged.push(next);
    }
  }

  return merged;
}

function sumIntervalMs(intervals: ReadonlyArray<TimeInterval>): number {
  let total = 0;
  for (const interval of intervals) {
    total += interval.endMs - interval.startMs;
  }
  return total;
}

function clipInterval(
  startMs: number,
  endMs: number,
  windowStartMs: number,
  windowEndMs: number
): TimeInterval | null {
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return null;
  }
  const clippedStart = Math.max(startMs, windowStartMs);
  const clippedEnd = Math.min(endMs, windowEndMs);
  if (clippedEnd <= clippedStart) {
    return null;
  }
  return { startMs: clippedStart, endMs: clippedEnd };
}

/**
 * Computes monthly SLA metrics for a single circuit using clipped, union-merged
 * automatic LINK_DOWN alerts and manual NOC events within the WIB month window.
 */
export function calculateCircuitMonthlySla(
  input: CircuitSlaInput
): CircuitMonthlySlaReport {
  const { circuit, window, alerts, manualEvents } = input;
  const windowStartMs = window.windowStart.getTime();
  const windowEndMs = window.windowEnd.getTime();
  const totalWindowSeconds = Math.round(window.totalWindowMs / 1000);

  if (circuit.createdAt.getTime() > windowEndMs || window.totalWindowMs <= 0) {
    return {
      month: window.month,
      windowStart: window.windowStart,
      windowEnd: window.windowEnd,
      totalWindowSeconds,
      circuitId: circuit.id,
      customerId: circuit.customerId,
      customerName: circuit.customerName,
      label: circuit.label,
      cactiGraphId: circuit.cactiGraphId,
      targetSlaPercent: circuit.targetSlaPercent,
      hasData: false,
      slaPercent: null,
      meetsTarget: null,
      totalDowntimeSeconds: 0,
      totalDowntimeMinutes: 0,
      excludedMinutes: 0,
      incidents: [],
    };
  }

  const downtimeIntervals: TimeInterval[] = [];
  const excludedIntervals: TimeInterval[] = [];
  const incidents: SlaIncidentItem[] = [];

  for (const alert of alerts) {
    if (alert.alertType !== undefined && alert.alertType !== "LINK_DOWN") {
      continue;
    }

    const clipped = clipInterval(
      alert.startedAt.getTime(),
      (alert.resolvedAt ?? window.windowEnd).getTime(),
      windowStartMs,
      windowEndMs
    );
    if (!clipped) {
      continue;
    }

    const countsTowardSla = !alert.excludedFromSla;
    if (countsTowardSla) {
      downtimeIntervals.push(clipped);
    } else {
      excludedIntervals.push(clipped);
    }

    const durationMs = clipped.endMs - clipped.startMs;
    const durationSeconds = Math.round(durationMs / 1000);
    incidents.push({
      id: alert.id,
      source: "ALERT",
      kind: "LINK_DOWN",
      countsTowardSla,
      excludedFromSla: alert.excludedFromSla,
      startedAt: new Date(clipped.startMs),
      endedAt: new Date(clipped.endMs),
      originalStartedAt: alert.startedAt,
      originalEndedAt: alert.resolvedAt,
      durationSeconds,
      durationMinutes: Math.round((durationMs / 60_000) * 100) / 100,
      message: alert.message,
      exclusionReason: alert.slaExclusionReason ?? null,
    });
  }

  for (const event of manualEvents) {
    const clipped = clipInterval(
      event.startedAt.getTime(),
      event.endedAt.getTime(),
      windowStartMs,
      windowEndMs
    );
    if (!clipped) {
      continue;
    }

    const countsTowardSla =
      event.eventType === "DOWNTIME" && event.countsTowardSla === true;
    if (countsTowardSla) {
      downtimeIntervals.push(clipped);
    } else {
      excludedIntervals.push(clipped);
    }

    const durationMs = clipped.endMs - clipped.startMs;
    const durationSeconds = Math.round(durationMs / 1000);
    incidents.push({
      id: event.id,
      source: "MANUAL",
      kind: event.eventType,
      countsTowardSla,
      excludedFromSla: !countsTowardSla,
      startedAt: new Date(clipped.startMs),
      endedAt: new Date(clipped.endMs),
      originalStartedAt: event.startedAt,
      originalEndedAt: event.endedAt,
      durationSeconds,
      durationMinutes: Math.round((durationMs / 60_000) * 100) / 100,
      message: event.reason,
      exclusionReason: countsTowardSla ? null : event.reason,
    });
  }

  incidents.sort(
    (a, b) =>
      a.startedAt.getTime() - b.startedAt.getTime() ||
      a.endedAt.getTime() - b.endedAt.getTime()
  );

  const mergedDowntimeMs = sumIntervalMs(mergeIntervals(downtimeIntervals));
  const mergedExcludedMs = sumIntervalMs(mergeIntervals(excludedIntervals));

  const totalDowntimeSeconds = Math.round(mergedDowntimeMs / 1000);
  const totalDowntimeMinutes =
    Math.round((mergedDowntimeMs / 60_000) * 100) / 100;
  const excludedMinutes = Math.round(mergedExcludedMs / 60_000);

  const rawSla =
    ((window.totalWindowMs - mergedDowntimeMs) / window.totalWindowMs) * 10000;
  const slaPercent = Math.max(0, Math.min(100, Math.round(rawSla) / 100));
  const meetsTarget = slaPercent >= circuit.targetSlaPercent;

  return {
    month: window.month,
    windowStart: window.windowStart,
    windowEnd: window.windowEnd,
    totalWindowSeconds,
    circuitId: circuit.id,
    customerId: circuit.customerId,
    customerName: circuit.customerName,
    label: circuit.label,
    cactiGraphId: circuit.cactiGraphId,
    targetSlaPercent: circuit.targetSlaPercent,
    hasData: true,
    slaPercent,
    meetsTarget,
    totalDowntimeSeconds,
    totalDowntimeMinutes,
    excludedMinutes,
    incidents,
  };
}
