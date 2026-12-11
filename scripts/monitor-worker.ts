import path from "node:path";
import { pathToFileURL } from "node:url";
import { getEnv } from "@/lib/env";
import { prisma } from "@/lib/prisma";
import {
  type RunMonitoringPassResult,
  runMonitoringPass,
} from "@/services/monitoring/service";

export interface MonitorWorkerOptions {
  intervalSeconds?: number;
  runPass?: () => Promise<RunMonitoringPassResult>;
  disconnectDb?: () => Promise<void>;
  log?: (message: string) => void;
  logError?: (message: string, error: unknown) => void;
}

export interface MonitorWorkerController {
  stop: () => Promise<void>;
  done: Promise<void>;
}

function resolveIntervalSeconds(explicitSeconds?: number): number {
  if (explicitSeconds !== undefined && explicitSeconds > 0) {
    return explicitSeconds;
  }
  const env = getEnv();
  return env.MONITOR_INTERVAL_SEC;
}

/**
 * Starts the periodic Cacti graph_xport monitoring loop with graceful stop support.
 */
export function startMonitorWorker(
  options: MonitorWorkerOptions = {}
): MonitorWorkerController {
  const intervalSeconds = resolveIntervalSeconds(options.intervalSeconds);
  const runPass = options.runPass ?? (() => runMonitoringPass());
  const disconnectDb = options.disconnectDb ?? (() => prisma.$disconnect());
  const log = options.log ?? ((msg: string) => console.info(msg));
  const logError =
    options.logError ??
    ((msg: string, err: unknown) =>
      console.error(msg, err instanceof Error ? err.message : "Unknown error"));

  let stopped = false;
  let sleepTimer: ReturnType<typeof setTimeout> | null = null;
  let resolveSleep: (() => void) | null = null;

  const waitNextInterval = (): Promise<void> => {
    if (stopped) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      resolveSleep = resolve;
      sleepTimer = setTimeout(() => {
        sleepTimer = null;
        resolveSleep = null;
        resolve();
      }, intervalSeconds * 1000);
    });
  };

  const loop = async (): Promise<void> => {
    log(`[monitor-worker] Started with interval=${intervalSeconds}s`);

    while (!stopped) {
      try {
        const result = await runPass();
        const reasonPart = result.skippedReason
          ? ` skippedReason=${result.skippedReason}`
          : "";
        log(
          `[monitor-worker] Pass complete: checked=${result.checked} openedAlerts=${result.openedAlerts} resolvedAlerts=${result.resolvedAlerts}${reasonPart}`
        );
      } catch (error) {
        logError("[monitor-worker] Pass failed:", error);
      }

      if (stopped) {
        break;
      }
      await waitNextInterval();
    }

    try {
      await disconnectDb();
    } catch (error) {
      logError("[monitor-worker] Failed to disconnect database:", error);
    }

    log("[monitor-worker] Stopped gracefully");
  };

  const done = loop();

  const stop = async (): Promise<void> => {
    if (stopped) {
      return done;
    }
    stopped = true;
    if (sleepTimer !== null) {
      clearTimeout(sleepTimer);
      sleepTimer = null;
    }
    if (resolveSleep !== null) {
      const wake = resolveSleep;
      resolveSleep = null;
      wake();
    }
    await done;
  };

  return { stop, done };
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) {
    return false;
  }
  return import.meta.url === pathToFileURL(path.resolve(entry)).href;
}

if (isExecutedDirectly()) {
  const worker = startMonitorWorker();
  let shuttingDown = false;

  const handleSignal = (signal: NodeJS.Signals) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(`[monitor-worker] Received ${signal}, shutting down...`);
    void worker
      .stop()
      .then(() => {
        process.exitCode = 0;
      })
      .catch((error) => {
        console.error(
          "[monitor-worker] Shutdown error:",
          error instanceof Error ? error.message : "Unknown error"
        );
        process.exitCode = 1;
      });
  };

  process.on("SIGINT", handleSignal);
  process.on("SIGTERM", handleSignal);
}
