# Passnet Corporate MRTG Portal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Passnet (PT PASS INTERNET INDONESIA) corporate MRTG monitoring, Cacti HTTP session proxy, in-portal Link Down (> 5 minutes) threshold monitor, standalone Monthly SLA report engine, trouble-ticket, and Admin NOC portal with Next.js 15 App Router, TypeScript, PostgreSQL, and Prisma, matching the V5 Corporate Navy & Ice-Mist UI design.

**Architecture:** One Next.js App Router codebase houses modular domain services (`cacti`, `auth`, `customers`, `monitoring`, `sla`, `tickets`, `notifications`), REST Route Handlers, React UI pages (`/login`, `/admin/login`, `/monitoring`, `/sla`, `/tickets`, `/admin`), and a lightweight polling worker (`scripts/monitor-worker.ts`). Customer credentials authenticate server-side against Cacti `1.2.30` over HTTP, store encrypted Cacti cookies in PostgreSQL (`AES-256-GCM`), and stream PNG graphs via an IDOR-safe proxy (`/api/graphs/[circuitId]`), while the monitor worker polls Cacti `graph_xport.php` CSV to raise portal alerts only when traffic stays down for > 300 seconds (> 5 minutes), and the standalone SLA engine calculates monthly uptime % in `Asia/Jakarta` (WIB) directly from PostgreSQL incident and maintenance records.

**Tech Stack:** Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS 4, Lucide React, PostgreSQL 16, Prisma 6, cheerio, zod, Vitest, React Testing Library, Playwright, Docker Compose.

**Spec:** [2026-12-10-passnet-mrtg-portal-design.md](file:///d:/Kerja/project/Mrtg%20client%20corp/docs/superpowers/specs/2026-12-10-passnet-mrtg-portal-design.md) and [passnet-mrtg-portal.figcraft](file:///d:/Kerja/project/Mrtg%20client%20corp/passnet-mrtg-portal.figcraft).

## Global Constraints

- Target Cacti server is pinned to **Cacti `1.2.30`** over **HTTP** (`CACTI_BASE_URL` server env var only, never user-supplied; production requires WireGuard/VPN or IP whitelist between VPS and Cacti).
- Never store plaintext Cacti passwords; encrypt Cacti session cookies at rest with `AES-256-GCM` (`iv:authTag:ciphertext`); issue only `passnet_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` in production, `SHA-256` token hash in DB).
- Background threshold monitor uses a dedicated read-only Cacti service account (`CACTI_SERVICE_USERNAME` / `CACTI_SERVICE_PASSWORD` in `.env`, optional; worker skips polling gracefully when unset) and raises `CircuitAlert` (`LINK_DOWN`) **only** when traffic (`inbound` and `outbound <= minTrafficBps`, default `0` bps, or `NaN`/missing) remains continuously down for **> `minDownSeconds` (default `300` seconds = > 5 minutes)** across >= 2 consecutive samples; auto-resolves on recovery. Notification output in Phase 1 is portal UI only (plus `notifications/hooks.ts` extension interface).
- Standalone Monthly SLA calculates `slaPercent` independently in `Asia/Jakarta` (`UTC+7`) from `CircuitAlert` (`LINK_DOWN`, `excludedFromSla = false`) and `SlaManualEvent` (`DOWNTIME` counts; `MAINTENANCE` reports as `excludedMinutes`), clipping cross-month intervals to `[monthStart, min(nextMonthStart, now)]`, merging overlaps before summing, returning `hasData: false` (`slaPercent: null`) if `circuit.createdAt > windowEnd`, rejecting future months (`400 FUTURE_MONTH_NOT_ALLOWED`), neutralizing CSV formula characters (`=`, `+`, `-`, `@`), and supporting browser `@media print` PDF export without Chromium server overhead.
- Admin NOC authenticates against local PostgreSQL `AdminUser` (`scrypt` password hash) at `/admin/login` so NOC operations continue during Cacti downtime.
- JSON API envelope is `{ ok: true, data: ... }` and `{ ok: false, error: { code, message } }` with HTTP error sanitization; exceptions are binary PNG `GET /api/graphs/[circuitId]` (`Content-Type: image/png`) and CSV exports `GET /api/sla/export` & `GET /api/admin/sla/export` (`text/csv; charset=utf-8`). All `BigInt` fields must be converted to `number` or `string` in JSON DTOs.
- Apply V5 FigCraft visual tokens: 7 color families (`#12264A`, `#19376D`, `#2155A4`, `#EBF2FC`, `#A83254`, `#FDF0F4`, `#F4F7FB`, `#EDF2F8`, `#1B6B4F`, `#EAF6F1`, `#8E520E`, `#FEF5E7`, `#B4232C`, `#FDEEEF`, border `#7A8CA5`), type scale `12/14/18/24/36px`, radii `4/6/8px`, 4px grid, zero gradients/neon, zero em dashes, 44px+ mobile tap targets (`390px`), explicit UI states (`Memuat`, `Kosong`, `Gagal Muat`, `Sesi Cacti Berakhir`), and official Passnet Bandung contacts (`+62 813-2442-2005`, WA `+62 89 9224 4777`, `Jl Kalijati Indah Barat No 48, Antapani Kulon, Bandung, Jawa Barat 40291`).
- Mandatory TDD (`RED -> GREEN -> REFACTOR`) with >= 80% test coverage across `src/services/` and `src/app/api/`.
- Local dev environment on Windows has Node `v26.4.0`, npm `11.17.0`, git `2.54.0`, and no local Docker daemon; unit/integration suites must run cleanly against mocked Prisma/Cacti adapters without Docker, while `Dockerfile` and `docker-compose.yml` target Linux VPS deployment.

## Review Focus

- Multi-cookie `Set-Cookie` parsing and `__csrf_magic` token extraction from both hidden `<input>` and inline `<script>` variables in Cacti `1.2.30` HTML responses (verified in Task 3).
- Cacti `graph_image.php` returning `200 OK` HTML login markup or `302` redirect when the upstream Cacti session expires; proxy must revoke the portal session and return `401 CACTI_SESSION_EXPIRED` instead of streaming HTML as an image (verified in Task 3 & Task 8).
- Cross-customer IDOR attempts on `GET /api/graphs/[circuitId]`, `GET /api/alerts`, `GET /api/sla`, `GET /api/sla/export`, and `GET /api/tickets/[id]` (verified in Tasks 8, 9, 10, 11).
- Cross-origin mutating requests (`Origin` mismatch against `Host`) and repeated failed logins (>10 attempts per 15 min per IP+username) rejected with `403` and `429` (verified in Tasks 1, 2, 7).
- Corrupt/tampered `encryptedCactiCookie` strings failing closed by deleting the compromised session and returning `401 CACTI_SESSION_EXPIRED` rather than `500` (verified in Task 2 & Task 8).
- `graph_xport.php` CSV `NaN`/empty values, exact `<= 300s` (`SUSPECT`, no alert) vs `> 300s` + >= 2 samples (`DOWN` + `ACTIVE` alert) boundary, auto-recovery (`UP` + `RESOLVED`), and safe `BigInt` JSON serialization (verified in Tasks 3, 5, 10).
- WIB (`Asia/Jakarta`, `UTC+7`) cross-month interval clipping (including leap year Feb 29 and MTD current-month window), overlapping auto+manual union merge preventing double-counting, `hasData: false` guard before `circuit.createdAt`, future-month `400` rejection, and CSV formula-injection neutralization (verified in Task 6 & Task 11).

---

### Task 1: Project Scaffold, Env Validation, HTTP Helpers & Prisma Schema

**Files:**
- Create: `package.json`, `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.example`
- Create: `src/lib/env.ts`, `src/lib/http.ts`, `src/lib/prisma.ts`
- Create: `prisma/schema.prisma`, `prisma/seed.ts`
- Test: `tests/lib/env-and-http.test.ts`

**Interfaces:**
- Consumes: `zod`, `@prisma/client`, Next.js `NextResponse`
- Produces:
  - `getEnv(): AppEnv` (`DATABASE_URL`, `CACTI_BASE_URL`, `SESSION_ENCRYPTION_KEY`, `SESSION_TTL_HOURS`, `CACTI_RRA_MAP?`, `CACTI_SERVICE_USERNAME?`, `CACTI_SERVICE_PASSWORD?`, `MONITOR_INTERVAL_SEC`, `SEED_ADMIN_EMAIL?`, `SEED_ADMIN_PASSWORD?`)
  - `okJson<T>(data: T, status?: number): NextResponse`
  - `errorJson(code: string, message: string, status: number): NextResponse`
  - `assertSameOrigin(request: Request): boolean`
  - `prisma: PrismaClient` singleton + 9 Prisma models (`AdminUser`, `CustomerProfile`, `CustomerCircuit` with `targetSlaPercent Float @default(99.5)`, `PortalSession`, `Ticket`, `TicketReply`, `CircuitThreshold`, `CircuitAlert` with `excludedFromSla`/`slaExclusionReason`, `SlaManualEvent`) + enums (`CircuitSource`, `SessionRole`, `TicketCategory`, `TicketPriority`, `TicketStatus`, `ReplyAuthorRole`, `ThresholdState`, `AlertType`, `AlertStatus`, `SlaEventType`)

- [ ] **Step 1: Initialize Node/Next/Vitest config & 9-model Prisma schema**
  Create `package.json` (`dev`, `build`, `typecheck`, `lint`, `test`, `test:coverage`, `test:e2e`, `prisma:generate`, `monitor:worker`), `tsconfig.json`, `next.config.ts`, `vitest.config.ts`, `.env.example`, and `prisma/schema.prisma` matching Spec Section 5. Run `npm install` and `npx prisma generate`.

- [ ] **Step 2: Write the failing test**

```ts
// tests/lib/env-and-http.test.ts
import { describe, expect, it } from "vitest";
import { parseEnv } from "@/lib/env";
import { assertSameOrigin, errorJson, okJson } from "@/lib/http";

describe("env & http helpers", () => {
  it("rejects non-http/https CACTI_BASE_URL or short SESSION_ENCRYPTION_KEY and defaults MONITOR_INTERVAL_SEC to 60", () => {
    expect(() =>
      parseEnv({
        DATABASE_URL: "postgresql://u:p@localhost:5432/db",
        CACTI_BASE_URL: "ftp://cacti.local",
        SESSION_ENCRYPTION_KEY: "short",
      })
    ).toThrow();

    const okEnv = parseEnv({
      DATABASE_URL: "postgresql://u:p@localhost:5432/db",
      CACTI_BASE_URL: "http://10.10.10.20/cacti/",
      SESSION_ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    });
    expect(okEnv.CACTI_BASE_URL).toBe("http://10.10.10.20/cacti");
    expect(okEnv.MONITOR_INTERVAL_SEC).toBe(60);
  });

  it("enforces Origin matching Host on mutating requests", () => {
    const okReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "POST",
      headers: { host: "mrtg.passnet.id", origin: "https://mrtg.passnet.id" },
    });
    const evilReq = new Request("https://mrtg.passnet.id/api/tickets", {
      method: "POST",
      headers: { host: "mrtg.passnet.id", origin: "https://evil.example" },
    });
    expect(assertSameOrigin(okReq)).toBe(true);
    expect(assertSameOrigin(evilReq)).toBe(false);
  });

  it("formats standard ok/error JSON envelopes", async () => {
    const resOk = okJson({ count: 2 }, 201);
    const resErr = errorJson("UNAUTHORIZED", "Silakan masuk.", 401);
    expect(resOk.status).toBe(201);
    expect(await resOk.json()).toEqual({ ok: true, data: { count: 2 } });
    expect(resErr.status).toBe(401);
    expect(await resErr.json()).toEqual({ ok: false, error: { code: "UNAUTHORIZED", message: "Silakan masuk." } });
  });
});
```

- [ ] **Step 3: Run test to verify it fails**
  Run: `npx vitest run tests/lib/env-and-http.test.ts`
  Expected: FAIL (`Cannot find module '@/lib/env'`).

- [ ] **Step 4: Implement `src/lib/env.ts`, `src/lib/http.ts`, `src/lib/prisma.ts`, and `prisma/seed.ts`**
  Validate env vars with Zod, verify `Origin`/`Host`, export `prisma` singleton and `seed.ts`.

- [ ] **Step 5: Run test to verify it passes**
  Run: `npx vitest run tests/lib/env-and-http.test.ts`
  Expected: PASS.

- [ ] **Step 6: Commit**
  Run: `git init` (if needed), `git add .` (excluding `.env`), `git commit -m "chore: scaffold Next.js project, 9-model Prisma schema, env and HTTP helpers"`.

---

### Task 2: Security Primitives & Portal Session Service

**Files:**
- Create: `src/services/auth/crypto.ts`, `src/services/auth/password.ts`, `src/services/auth/rate-limit.ts`, `src/services/auth/session.ts`
- Test: `tests/services/auth/security.test.ts`

**Interfaces:**
- Consumes: `src/lib/prisma.ts`, `src/lib/env.ts`
- Produces: `encryptSecret`, `decryptSecret`, `hashPassword`, `verifyPassword`, `checkRateLimit`, `resetRateLimit`, `createCustomerSession`, `createAdminSession`, `getSessionFromToken`, `revokeSessionById`, `requireCustomerSession`, `requireAdminSession`, `SESSION_COOKIE_NAME`

- [ ] **Step 1: Write the failing test (Review Focus #4 & #5)**
  Assert AES-256-GCM encryption/tamper rejection, `scrypt` timing-safe hash/verify, `10 / 15m` rate limit blocking, and fail-closed deletion when `encryptedCactiCookie` decryption fails.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/services/auth/security.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `crypto.ts`, `password.ts`, `rate-limit.ts`, `session.ts`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/services/auth/security.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/services/auth tests/services/auth && git commit -m "feat: add AES-256-GCM cookie crypto, scrypt auth, rate limit, and portal sessions"`.

---

### Task 3: Cacti 1.2.30 HTTP Session Adapter, Graph Parser & `graph_xport.php` CSV Parser

**Files:**
- Create: `src/services/cacti/types.ts`, `src/services/cacti/parser.ts`, `src/services/cacti/client.ts`
- Create: `tests/fixtures/cacti-1.2.30-login.html`, `tests/fixtures/cacti-1.2.30-graphs.html`, `tests/fixtures/cacti-1.2.30-xport.csv`
- Test: `tests/services/cacti/cacti-client.test.ts`

**Interfaces:**
- Consumes: `cheerio`, `src/lib/env.ts`
- Produces: `GraphRange`, `CactiGraphItem`, `CactiCsvSample`, `extractCsrfToken`, `parseAllowedGraphsHtml`, `parseGraphXportCsv`, `createCactiClient` (`login`, `fetchAllowedGraphs`, `fetchGraphImage`, `fetchGraphCsv`, `checkHealth`)

- [ ] **Step 1: Add Cacti 1.2.30 HTML & `graph_xport.php` CSV fixtures + write failing test (Review Focus #1, #2 & #6)**
  Test CSRF extraction, `graph_view.php` deduplication, multi `Set-Cookie` merge, `image/png` vs HTML login `SESSION_EXPIRED` on `graph_image.php`, and CSV parsing including `0` and `"NaN"` -> `null`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/services/cacti/cacti-client.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `types.ts`, `parser.ts`, `client.ts`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/services/cacti/cacti-client.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/services/cacti tests/fixtures tests/services/cacti && git commit -m "feat: implement Cacti 1.2.30 HTTP adapter, graph parser, and graph_xport CSV parser"`.

---

### Task 4: Customer Sync, Ticket Domain Services & Notification Hooks

**Files:**
- Create: `src/services/customers/service.ts`, `src/services/tickets/service.ts`, `src/services/notifications/hooks.ts`
- Test: `tests/services/domain/customers-and-tickets.test.ts`

**Interfaces:**
- Consumes: `src/lib/prisma.ts`, `src/services/cacti/types.ts`
- Produces: `syncCustomerFromCacti`, `listCustomerCircuits`, `assertCustomerOwnsCircuit`, `createCustomerTicket`, `listCustomerTickets`, `getCustomerTicketDetail`, `addAdminTicketReply`, `notificationHooks`

- [ ] **Step 1: Write the failing test**
  Verify `displayAlias` & `MANUAL_OVERRIDE` preservation during Cacti sync, default `CircuitThreshold` provisioning, and `CIRCUIT_NOT_FOUND` rejection on foreign `circuitId` during ticket creation.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/services/domain/customers-and-tickets.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `customers/service.ts`, `tickets/service.ts`, `notifications/hooks.ts`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/services/domain/customers-and-tickets.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/services/customers src/services/tickets src/services/notifications tests/services/domain && git commit -m "feat: add customer Cacti sync, ticket domain services, and alert/ticket hooks"`.

---

### Task 5: Traffic Threshold & Link Down (> 5 Menit) Monitoring Engine

**Files:**
- Create: `src/services/monitoring/evaluator.ts`, `src/services/monitoring/service.ts`, `scripts/monitor-worker.ts`
- Test: `tests/services/monitoring/threshold-evaluator.test.ts`

**Interfaces:**
- Consumes: `src/lib/prisma.ts`, `src/services/cacti/client.ts`, `src/services/notifications/hooks.ts`
- Produces: `evaluateCircuitSamples`, `runMonitoringPass`, `serializeThresholdDto`, `serializeAlertDto`, `scripts/monitor-worker.ts`

- [ ] **Step 1: Write the failing test (Review Focus #6)**
  Assert: `0s` and `<= 300s` -> `SUSPECT` (`action: "NONE"`), `360s` (> `300s`) + >= 2 down samples (including `NaN`) -> `DOWN` (`OPEN_LINK_DOWN`), normal traffic -> `UP` (`RESOLVE_LINK_DOWN`), and `BigInt` fields serialize cleanly to JSON numbers.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/services/monitoring/threshold-evaluator.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `evaluator.ts`, `service.ts`, and `scripts/monitor-worker.ts`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/services/monitoring/threshold-evaluator.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/services/monitoring scripts/monitor-worker.ts tests/services/monitoring && git commit -m "feat: add >5-minute link-down evaluator, Cacti xport monitor service, and worker"`.

---

### Task 6: Standalone Monthly SLA Calculation & CSV Export Engine

**Files:**
- Create: `src/services/sla/calculator.ts`, `src/services/sla/csv.ts`, `src/services/sla/service.ts`
- Test: `tests/services/sla/sla-calculator.test.ts`

**Interfaces:**
- Consumes: `src/lib/prisma.ts` (`CustomerCircuit`, `CircuitAlert`, `SlaManualEvent`)
- Produces:
  - `resolveWibMonthWindow(month: string, now?: Date): { month: string; windowStart: Date; windowEnd: Date; totalWindowMs: number }` (throws `INVALID_MONTH` or `FUTURE_MONTH_NOT_ALLOWED`)
  - `mergeIntervals(intervals: Array<{ startMs: number; endMs: number }>): Array<{ startMs: number; endMs: number }>`
  - `calculateCircuitMonthlySla(input: CircuitSlaInput): CircuitMonthlySlaReport` (`hasData`, `slaPercent`, `targetSlaPercent`, `meetsTarget`, `totalDowntimeSeconds`, `excludedMinutes`, `incidents[]`)
  - `getCustomerMonthlySla(params: { customerId: string; month: string; circuitId?: string; now?: Date }, db?: PrismaClient)`
  - `getAdminMonthlySla(params: { month: string; customerId?: string; now?: Date }, db?: PrismaClient)`
  - `formatSlaCsv(reportRows: CircuitMonthlySlaReport[]): string`

- [ ] **Step 1: Write the failing test (Review Focus #7)**

```ts
// tests/services/sla/sla-calculator.test.ts
import { describe, expect, it } from "vitest";
import { calculateCircuitMonthlySla, resolveWibMonthWindow } from "@/services/sla/calculator";
import { escapeCsvCell, formatSlaCsv } from "@/services/sla/csv";

describe("standalone monthly SLA calculator & CSV export", () => {
  it("resolves WIB month windows including leap year Feb 29 and rejects future months", () => {
    const feb2024 = resolveWibMonthWindow("2024-02", new Date("2026-12-11T03:00:00Z"));
    expect(feb2024.totalWindowMs).toBe(29 * 86_400_000);
    expect(() => resolveWibMonthWindow("2027-05", new Date("2026-12-11T03:00:00Z"))).toThrow("FUTURE_MONTH_NOT_ALLOWED");
  });

  it("clips cross-month incidents, merges overlapping auto+manual intervals, and ignores excluded/maintenance events", () => {
    const window = resolveWibMonthWindow("2026-11", new Date("2026-12-11T03:00:00Z")); // 30 days = 2592000s
    const report = calculateCircuitMonthlySla({
      circuit: { id: "c1", label: "Circuit Utama", cactiGraphId: 101, targetSlaPercent: 99.5, createdAt: new Date("2026-01-01T00:00:00Z") },
      window,
      alerts: [
        // Starts Oct 31 23:50 WIB, ends Nov 01 00:10 WIB -> only 10 min (600s) inside Nov!
        { id: "a1", startedAt: new Date("2026-10-31T16:50:00Z"), resolvedAt: new Date("2026-10-31T17:10:00Z"), excludedFromSla: false, message: "Down lintas bulan" },
        // Excluded alert -> must not count
        { id: "a2", startedAt: new Date("2026-11-10T01:00:00Z"), resolvedAt: new Date("2026-11-10T05:00:00Z"), excludedFromSla: true, message: "False alarm", slaExclusionReason: "Testing" },
      ],
      manualEvents: [
        // Overlaps Nov 01 00:05..00:15 WIB -> union is 00:00..00:15 = 15 min (900s), NOT 20 min!
        { id: "m1", eventType: "DOWNTIME", countsTowardSla: true, startedAt: new Date("2026-10-31T17:05:00Z"), endedAt: new Date("2026-10-31T17:15:00Z"), reason: "FO cut" },
        { id: "m2", eventType: "MAINTENANCE", countsTowardSla: false, startedAt: new Date("2026-11-15T17:00:00Z"), endedAt: new Date("2026-11-15T18:00:00Z"), reason: "Upgrade POP" },
      ],
    });
    expect(report.hasData).toBe(true);
    expect(report.totalDowntimeSeconds).toBe(900);
    expect(report.excludedMinutes).toBe(300); // 240m excluded alert + 60m maintenance
    expect(report.slaPercent).toBe(99.97);
    expect(report.meetsTarget).toBe(true);
  });

  it("returns hasData: false (slaPercent: null) before circuit createdAt and neutralizes CSV formula injection", () => {
    const window = resolveWibMonthWindow("2026-10", new Date("2026-12-11T03:00:00Z"));
    const futureCircuit = calculateCircuitMonthlySla({
      circuit: { id: "c2", label: "=CMD|calc", cactiGraphId: 102, targetSlaPercent: 99.5, createdAt: new Date("2026-11-05T00:00:00Z") },
      window,
      alerts: [],
      manualEvents: [],
    });
    expect(futureCircuit.hasData).toBe(false);
    expect(futureCircuit.slaPercent).toBeNull();
    expect(escapeCsvCell("=CMD|calc")).toBe("'=CMD|calc");
    expect(formatSlaCsv([futureCircuit])).toContain("'=CMD|calc");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/services/sla/sla-calculator.test.ts`
  Expected: FAIL (`Cannot find module '@/services/sla/calculator'`).

- [ ] **Step 3: Implement `calculator.ts`, `csv.ts`, and `service.ts`**
  Use explicit `+07:00` (`Asia/Jakarta`) ISO offsets (`YYYY-MM-01T00:00:00+07:00`) for exact WIB boundaries regardless of server OS timezone, clip intervals `[max(start, windowStart), min(end, windowEnd)]`, union-merge sorted intervals, track excluded/maintenance minutes separately, guard `circuit.createdAt > windowEnd`, and escape leading `=`, `+`, `-`, `@`, `\t`, `\r` in `escapeCsvCell`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/services/sla/sla-calculator.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/services/sla tests/services/sla && git commit -m "feat: add standalone WIB monthly SLA calculator and safe CSV exporter"`.

---

### Task 7: Auth API Routes (`/api/auth/*`)

**Files:**
- Create: `src/app/api/auth/login/route.ts`, `src/app/api/auth/admin/login/route.ts`, `src/app/api/auth/logout/route.ts`, `src/app/api/auth/me/route.ts`
- Test: `tests/api/auth-routes.test.ts`

**Interfaces:**
- Consumes: `src/lib/http.ts`, `src/services/auth/*`, `src/services/cacti/client.ts`, `src/services/customers/service.ts`
- Produces: Customer Cacti login, Admin local login, logout, and session lookup endpoints

- [ ] **Step 1: Write the failing test (Review Focus #4)**
  Assert cross-origin `403`, missing fields `400`, invalid Cacti credentials `401`, rate limit `429`, and valid login setting `HttpOnly` `passnet_session` cookie.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/auth-routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement the 4 Auth Route Handlers**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/auth-routes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/api/auth tests/api/auth-routes.test.ts && git commit -m "feat: add customer Cacti login, admin local login, logout, and me routes"`.

---

### Task 8: Customer Circuits & Secure Cacti Graph Proxy API

**Files:**
- Create: `src/app/api/circuits/route.ts`, `src/app/api/circuits/sync/route.ts`, `src/app/api/graphs/[circuitId]/route.ts`
- Test: `tests/api/graph-proxy-routes.test.ts`

**Interfaces:**
- Consumes: `src/services/auth/session.ts`, `src/services/customers/service.ts`, `src/services/cacti/client.ts`
- Produces: `GET /api/circuits`, `POST /api/circuits/sync`, `GET /api/graphs/[circuitId]?range=daily|weekly|30d`

- [ ] **Step 1: Write the failing test (Review Focus #2, #3, #5)**
  Assert unauth `401`, invalid range `400`, foreign `circuitId` `404` anti-IDOR, PNG streaming `200 image/png`, and upstream HTML session expiry returning `401 CACTI_SESSION_EXPIRED` + revoking DB session.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/graph-proxy-routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `/api/circuits`, `/api/circuits/sync`, `/api/graphs/[circuitId]`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/graph-proxy-routes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/api/circuits src/app/api/graphs tests/api/graph-proxy-routes.test.ts && git commit -m "feat: add customer circuit list, sync, and IDOR-safe Cacti PNG proxy"`.

---

### Task 9: Customer Ticket API Routes

**Files:**
- Create: `src/app/api/tickets/route.ts`, `src/app/api/tickets/[id]/route.ts`
- Test: `tests/api/customer-tickets-routes.test.ts`

**Interfaces:**
- Consumes: `src/services/auth/session.ts`, `src/services/tickets/service.ts`
- Produces: `GET /api/tickets`, `POST /api/tickets`, `GET /api/tickets/[id]`

- [ ] **Step 1: Write the failing test (Review Focus #3)**
  Assert customer filter, `201` creation with `TKT-XXXX`, and `404` on foreign ticket IDs.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/customer-tickets-routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement `/api/tickets` and `/api/tickets/[id]`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/customer-tickets-routes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/api/tickets tests/api/customer-tickets-routes.test.ts && git commit -m "feat: add customer ticket list, detail, and creation API routes"`.

---

### Task 10: Portal Alert & Threshold Config API Routes

**Files:**
- Create: `src/app/api/alerts/route.ts`, `src/app/api/admin/alerts/route.ts`, `src/app/api/admin/alerts/check-now/route.ts`, `src/app/api/admin/circuits/[circuitId]/threshold/route.ts`
- Test: `tests/api/alerts-and-thresholds-routes.test.ts`

**Interfaces:**
- Consumes: `src/services/auth/session.ts`, `src/services/monitoring/service.ts`, `src/services/monitoring/evaluator.ts`
- Produces: `GET /api/alerts`, `GET /api/admin/alerts`, `POST /api/admin/alerts/check-now`, `PATCH /api/admin/circuits/[circuitId]/threshold`

- [ ] **Step 1: Write the failing test (Review Focus #3 & #6)**
  Assert customer scoping on `/api/alerts`, `403` for non-admin on `/api/admin/alerts*`, valid `BigInt`-safe JSON response on threshold update (`minDownSeconds >= 60`).

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/alerts-and-thresholds-routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement all 4 alert & threshold route handlers**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/alerts-and-thresholds-routes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/api/alerts src/app/api/admin/alerts src/app/api/admin/circuits tests/api/alerts-and-thresholds-routes.test.ts && git commit -m "feat: add customer/admin link-down alerts and circuit threshold config API routes"`.

---

### Task 11: Customer & Admin Monthly SLA API Routes

**Files:**
- Create: `src/app/api/sla/route.ts`, `src/app/api/sla/export/route.ts`
- Create: `src/app/api/admin/sla/route.ts`, `src/app/api/admin/sla/export/route.ts`, `src/app/api/admin/alerts/[alertId]/sla/route.ts`, `src/app/api/admin/circuits/[circuitId]/sla-events/route.ts`
- Test: `tests/api/sla-routes.test.ts`

**Interfaces:**
- Consumes: `src/services/auth/session.ts`, `src/services/sla/service.ts`, `src/services/sla/csv.ts`
- Produces:
  - `GET /api/sla?month=YYYY-MM&circuitId=...`
  - `GET /api/sla/export?month=YYYY-MM&format=csv`
  - `GET /api/admin/sla?month=YYYY-MM&customerId=...`
  - `GET /api/admin/sla/export?month=YYYY-MM&format=csv`
  - `PATCH /api/admin/alerts/[alertId]/sla` (`excludedFromSla: boolean`, `slaExclusionReason?: string`)
  - `POST /api/admin/circuits/[circuitId]/sla-events` (`eventType: "DOWNTIME" | "MAINTENANCE"`, `startedAt`, `endedAt` > `startedAt`, `reason`)

- [ ] **Step 1: Write the failing test (Review Focus #3 & #7)**
  Assert:
  - `GET /api/sla?month=2029-01` returns `400 FUTURE_MONTH_NOT_ALLOWED`.
  - `GET /api/sla` passes `session.customerId` so Customer A cannot query Customer B's circuit SLA.
  - `GET /api/sla/export?month=2026-11&format=csv` returns `Content-Type: text/csv; charset=utf-8`, `Content-Disposition: attachment`, and escaped CSV formula cells.
  - Non-admin calling `/api/admin/sla` or `/api/admin/alerts/[id]/sla` receives `403`.
  - `POST /api/admin/circuits/[id]/sla-events` rejects `endedAt <= startedAt` with `400`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/sla-routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement all 6 SLA API Route Handlers**
  Enforce `requireCustomerSession()` on `/api/sla*`, `requireAdminSession()` + `assertSameOrigin()` on admin mutations, and default `month` to current WIB `YYYY-MM`.

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/sla-routes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/api/sla src/app/api/admin/sla src/app/api/admin/alerts src/app/api/admin/circuits tests/api/sla-routes.test.ts && git commit -m "feat: add customer and admin monthly SLA calculation, event, and CSV export routes"`.

---

### Task 12: Admin NOC Customer, Circuit Alias/SLA Target & Cacti Health API

**Files:**
- Create: `src/app/api/admin/customers/route.ts`, `src/app/api/admin/customers/[id]/route.ts`, `src/app/api/admin/customers/[id]/circuits/route.ts`, `src/app/api/admin/circuits/[circuitId]/route.ts`, `src/app/api/admin/cacti/health/route.ts`
- Test: `tests/api/admin-customers-routes.test.ts`

**Interfaces:**
- Consumes: `src/services/auth/session.ts`, `src/services/customers/service.ts`, `src/services/cacti/client.ts`
- Produces: Admin customer CRUD, `MANUAL_OVERRIDE` circuit assignment, `PATCH /api/admin/circuits/[circuitId]` (supporting `displayAlias`, `description`, `targetSlaPercent` `90..100`, `isActive`), and Cacti HTTP health check

- [ ] **Step 1: Write the failing test**
  Assert customer role -> `403`, updating `targetSlaPercent: 99.9` & `displayAlias` succeeds (rejecting `105` -> `400`), and `/api/admin/cacti/health` reports Cacti reachability.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/admin-customers-routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement all 5 Admin Customer & Health route handlers**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/admin-customers-routes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/api/admin/customers src/app/api/admin/circuits/\[circuitId\]/route.ts src/app/api/admin/cacti tests/api/admin-customers-routes.test.ts && git commit -m "feat: add admin customer management, circuit alias/SLA target, and Cacti health routes"`.

---

### Task 13: Admin NOC Ticket Queue & Reply API

**Files:**
- Create: `src/app/api/admin/tickets/route.ts`, `src/app/api/admin/tickets/[id]/route.ts`, `src/app/api/admin/tickets/[id]/replies/route.ts`
- Test: `tests/api/admin-tickets-routes.test.ts`

**Interfaces:**
- Consumes: `src/services/auth/session.ts`, `src/services/tickets/service.ts`
- Produces: Admin incoming ticket queue, status updates, and NOC reply messages

- [ ] **Step 1: Write the failing test**
  Assert non-admin -> `403`, resolving sets `resolvedAt`, and posting a reply creates an `ADMIN` `TicketReply`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/api/admin-tickets-routes.test.ts`
  Expected: FAIL.

- [ ] **Step 3: Implement the 3 Admin Ticket route handlers**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/api/admin-tickets-routes.test.ts`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/api/admin/tickets tests/api/admin-tickets-routes.test.ts && git commit -m "feat: add admin NOC ticket queue status and reply endpoints"`.

---

### Task 14: Shared V5 Design Tokens, Print-PDF CSS, Layout Shell & Login Pages

**Files:**
- Create: `src/app/globals.css`, `src/app/layout.tsx`
- Create: `src/components/layout/PassnetEmblem.tsx`, `src/components/layout/PortalHeader.tsx`, `src/components/layout/PassnetFooter.tsx`
- Create: `src/app/login/page.tsx`, `src/app/admin/login/page.tsx`
- Test: `tests/ui/login-pages.test.tsx`

**Interfaces:**
- Consumes: `/api/auth/login`, `/api/auth/admin/login`, `/api/auth/logout`
- Produces: V5 CSS variables, `@media print` clean A4 report styles (`no-print` class hiding buttons/nav), 3-tab customer nav (`Monitoring Traffic`, `Laporan SLA`, `Tiket Kendala`), Passnet Bandung footer, `/login` (`Username Cacti` + skyline blocks), and `/admin/login`.

- [ ] **Step 1: Write the failing UI test**
  Verify `/login` renders `Username Cacti`, `Kata Sandi`, Passnet Bandung contacts (`+62 813-2442-2005`, `+62 89 9224 4777`), `PortalHeader` shows `Monitoring Traffic`, `Laporan SLA`, `Tiket Kendala`, and `/admin/login` renders local Admin NOC login.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ui/login-pages.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement V5 layout tokens, `@media print` rules, shell components, and both login pages**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/ui/login-pages.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/app/globals.css src/app/layout.tsx src/app/login src/app/admin/login src/components/layout tests/ui/login-pages.test.tsx && git commit -m "feat: add V5 tokens, print CSS, 3-tab shell, and customer/admin login UI"`.

---

### Task 15: Customer MRTG Monitoring, Link Down Banner & Mobile Reflow UI

**Files:**
- Create: `src/components/mrtg/LinkDownAlertBanner.tsx`, `src/components/mrtg/CircuitContextBar.tsx`, `src/components/mrtg/GraphViewport.tsx`, `src/components/mrtg/HistoryPreviewStrip.tsx`, `src/components/mrtg/NocHelpCard.tsx`
- Create: `src/app/monitoring/page.tsx`, `src/app/page.tsx`
- Test: `tests/ui/monitoring-page.test.tsx`

**Interfaces:**
- Consumes: `GET /api/circuits`, `POST /api/circuits/sync`, `GET /api/graphs/[circuitId]?range=daily|weekly|30d`, `GET /api/alerts`
- Produces: Customer Monitoring desktop (`1440px`) + mobile (`390px` with 3-item bottom nav) UI matching V5 Frames `02` & `05`, plus Corporate Crimson `LinkDownAlertBanner` when active `LINK_DOWN` alert (> 5 menit) exists.

- [ ] **Step 1: Write the failing UI test**
  Verify range tab switching (`daily`/`weekly`/`30d`), `LinkDownAlertBanner` visibility on active alert, explicit loading/empty/`Sesi Cacti Berakhir` states, and `>= 44px` tap targets.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ui/monitoring-page.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement MRTG components & `/monitoring` + `/` pages**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/ui/monitoring-page.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/components/mrtg src/app/monitoring src/app/page.tsx tests/ui/monitoring-page.test.tsx && git commit -m "feat: add customer MRTG Cacti viewer, link-down portal banner, and mobile UI"`.

---

### Task 16: Customer Tickets UI

**Files:**
- Create: `src/components/tickets/TicketList.tsx`, `src/components/tickets/CreateTicketForm.tsx`
- Create: `src/app/tickets/page.tsx`
- Test: `tests/ui/tickets-page.test.tsx`

**Interfaces:**
- Consumes: `GET /api/circuits`, `GET /api/tickets`, `POST /api/tickets`, `GET /api/tickets/[id]`
- Produces: Split customer tickets workbench matching V5 Frame `03`

- [ ] **Step 1: Write the failing UI test**
  Verify status filter tabs, NOC reply callout display, `circuitId` query prefill, and live prepend on `POST /api/tickets`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ui/tickets-page.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement `TicketList.tsx`, `CreateTicketForm.tsx`, and `src/app/tickets/page.tsx`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/ui/tickets-page.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/components/tickets src/app/tickets tests/ui/tickets-page.test.tsx && git commit -m "feat: add customer trouble ticket list and create-ticket rail UI"`.

---

### Task 17: Customer Monthly SLA Report UI (`/sla`)

**Files:**
- Create: `src/components/sla/SlaSummaryTable.tsx`, `src/components/sla/SlaIncidentTable.tsx`
- Create: `src/app/sla/page.tsx`
- Test: `tests/ui/sla-page.test.tsx`

**Interfaces:**
- Consumes: `GET /api/sla?month=YYYY-MM&circuitId=...`, `GET /api/sla/export?month=YYYY-MM&format=csv`
- Produces: Reusable `SlaSummaryTable` & `SlaIncidentTable` components (V5 hairline tables, `#1B6B4F` `Memenuhi Target` / `#B4232C` `Di Bawah Target` pills, `Belum Ada Data` when `hasData: false`), month picker, CSV download link, `Cetak / Simpan PDF` (`window.print()`) button, and print-only PT PASS INTERNET INDONESIA Bandung letterhead.

- [ ] **Step 1: Write the failing UI test**
  Verify month selector fetches `/api/sla?month=...`, renders `99.97%` (`Memenuhi Target`) vs `Belum Ada Data`, lists automatic + maintenance intervals separately, and triggers `window.print()` on `Cetak / Simpan PDF`.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ui/sla-page.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement `SlaSummaryTable.tsx`, `SlaIncidentTable.tsx`, and `src/app/sla/page.tsx`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/ui/sla-page.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/components/sla src/app/sla tests/ui/sla-page.test.tsx && git commit -m "feat: add customer standalone monthly SLA report UI with CSV and print-PDF"`.

---

### Task 18: Admin NOC Workbench, Active Link Down Panel & Admin SLA UI

**Files:**
- Create: `src/components/admin/ActiveAlertsPanel.tsx`, `src/components/admin/CustomerTable.tsx`, `src/components/admin/CircuitInspectorRail.tsx`, `src/components/admin/AdminTicketQueue.tsx`, `src/components/admin/AdminSlaPanel.tsx`
- Create: `src/app/admin/page.tsx`
- Test: `tests/ui/admin-page.test.tsx`

**Interfaces:**
- Consumes: `/api/admin/customers*`, `/api/admin/circuits/*`, `/api/admin/alerts*`, `/api/admin/sla*`, `/api/admin/tickets*`, `/api/admin/cacti/health`, plus `SlaSummaryTable` & `SlaIncidentTable`
- Produces: Admin NOC Workbench matching V5 Frame `04` + `ActiveAlertsPanel` (`Cek Sekarang`) + per-circuit threshold & `targetSlaPercent` controls in `CircuitInspectorRail` + `AdminSlaPanel` tab (exclude/include alert toggle, add manual `DOWNTIME`/`MAINTENANCE` event, CSV/PDF export).

- [ ] **Step 1: Write the failing UI test**
  Verify `ActiveAlertsPanel` + `Cek Sekarang`, `CircuitInspectorRail` alias/`targetSlaPercent`/threshold (`300s`) updates, `AdminSlaPanel` toggling `excludedFromSla` + creating `SlaManualEvent`, and Admin ticket replies.

- [ ] **Step 2: Run test to verify it fails**
  Run: `npx vitest run tests/ui/admin-page.test.tsx`
  Expected: FAIL.

- [ ] **Step 3: Implement all Admin NOC components & `src/app/admin/page.tsx`**

- [ ] **Step 4: Run test to verify it passes**
  Run: `npx vitest run tests/ui/admin-page.test.tsx`
  Expected: PASS.

- [ ] **Step 5: Commit**
  Run: `git add src/components/admin src/app/admin tests/ui/admin-page.test.tsx && git commit -m "feat: add Admin NOC workbench, alerts panel, threshold and SLA management UI"`.

---

### Task 19: VPS Docker Compose (`web` + `monitor` + `postgres`), Playwright E2E & Antislop Runtime Verification

**Files:**
- Create: `Dockerfile`, `docker-compose.yml`, `playwright.config.ts`, `e2e/portal.spec.ts`, `README.md`

**Interfaces:**
- Consumes: Built Next.js app + `scripts/monitor-worker.ts` + mocked Cacti HTTP stub server during E2E
- Produces: Multi-stage `Dockerfile`, 3-service `docker-compose.yml` (`postgres`, `web`, `monitor`), Playwright E2E + Antislop visual verification (`1440px` & `390px`), and VPS deployment README covering WireGuard/IP whitelist for HTTP Cacti access.

- [ ] **Step 1: Write Playwright E2E & Antislop layout test (`e2e/portal.spec.ts` + `playwright.config.ts`)**
  Cover:
  1. Customer Cacti login -> `/monitoring` -> `24 Jam` / `7 Hari` / `30 Hari` switch (`naturalWidth > 0`) -> visible Link Down (> 5 menit) banner.
  2. Navigate `/sla` -> verify monthly SLA recalculation table + CSV download status `200`.
  3. Mobile `390x844` check across `/monitoring`, `/sla`, `/tickets` -> `scrollWidth <= innerWidth` and interactive buttons `>= 44px`.
  4. Admin NOC `/admin/login` -> exclude alert / add maintenance event -> verify `/sla` updates + reply to customer ticket.
  5. Assert zero literal U+2014 em dash characters rendered across all pages.

- [ ] **Step 2: Create `Dockerfile`, `docker-compose.yml` (with `monitor` service), and `README.md`**

- [ ] **Step 3: Run full test, coverage, typecheck, lint, build, and Playwright verification**
  Run:
  - `npm run test:coverage` (Expected: 100% pass, >= 80% coverage on `src/services/` & `src/app/api/`)
  - `npm run typecheck` (Expected: exit 0)
  - `npm run lint` (Expected: exit 0)
  - `npm run build` (Expected: exit 0)
  - `npm run test:e2e` (verify where PostgreSQL test instance is available)

- [ ] **Step 4: Commit**
  Run: `git add Dockerfile docker-compose.yml playwright.config.ts e2e README.md next.config.ts && git commit -m "chore: add Docker Compose web+monitor stack, Playwright E2E, and runtime checks"`.
