import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/services/auth/password";

function loadDotEnvIfPresent(): void {
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) {
    return;
  }

  const content = fs.readFileSync(envPath, "utf8");
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }

    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }

    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadDotEnvIfPresent();

const EM_DASH = "\u2014";

// Valid 1x1 transparent PNG so browser <img> elements report naturalWidth > 0.
const ONE_BY_ONE_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64"
);

const CACTI_MOCK_COOKIE = "Cacti=e2ecactisession123";
const CACTI_CSRF_TOKEN = "sid:e2ecacti1234567890abcdef,1765425000";

const E2E_CUSTOMER_USERNAME =
  process.env.E2E_CUSTOMER_USERNAME ?? "pt_e2e_corp";
const E2E_CUSTOMER_PASSWORD =
  process.env.E2E_CUSTOMER_PASSWORD ?? "e2e-cacti-pass";
const E2E_SERVICE_USERNAME =
  process.env.CACTI_SERVICE_USERNAME ?? "svc_e2e_ro";
const E2E_SERVICE_PASSWORD =
  process.env.CACTI_SERVICE_PASSWORD ?? "svc-e2e-password";
const E2E_ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? "e2e-noc@passnet.id";
const E2E_ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD ?? "E2eAdminPass123!";

function formatCactiUtcDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate()
  )} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(
    date.getUTCSeconds()
  )}`;
}

function buildXportCsv(graphId: number, nowMs: number): string {
  const stepMs = 5 * 60 * 1000;
  const t1 = new Date(nowMs - 3 * stepMs);
  const t2 = new Date(nowMs - 2 * stepMs);
  const t3 = new Date(nowMs - 1 * stepMs);
  const t4 = new Date(nowMs);

  const downRows = [
    `"${formatCactiUtcDate(t1)}","0","0"`,
    `"${formatCactiUtcDate(t2)}","0","0"`,
    `"${formatCactiUtcDate(t3)}","0","0"`,
    `"${formatCactiUtcDate(t4)}","0","0"`,
  ];
  const upRows = [
    `"${formatCactiUtcDate(t1)}","15420000","6210000"`,
    `"${formatCactiUtcDate(t2)}","16100000","6420000"`,
    `"${formatCactiUtcDate(t3)}","14800000","5980000"`,
    `"${formatCactiUtcDate(t4)}","15900000","6350000"`,
  ];
  const rows = graphId === 101 ? downRows : upRows;

  return [
    `"Title:","'PT E2E Nusantara - Graph #${graphId}'"`,
    `"Vertical Label:","'bits per second'"`,
    `"Start Date:","${formatCactiUtcDate(t1)}"`,
    `"End Date:","${formatCactiUtcDate(t4)}"`,
    `"Step:","300"`,
    `"Total Rows:","4"`,
    `"Graph ID:","${graphId}"`,
    `"Host ID:","12"`,
    ``,
    `"Date","Inbound","Outbound"`,
    ...rows,
  ].join("\n");
}

function readRequestBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function buildLoginHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Login to Cacti</title></head>
<body class="loginBody">
  <form id="login" name="login" method="post" action="index.php">
    <input type="hidden" name="action" value="login" />
    <input type="hidden" name="__csrf_magic" value="${CACTI_CSRF_TOKEN}" />
    <input type="text" id="login_username" name="login_username" value="" />
    <input type="password" id="login_password" name="login_password" />
    <button type="submit">Login</button>
  </form>
  <script type="text/javascript">var csrfMagicToken = '${CACTI_CSRF_TOKEN}';</script>
</body>
</html>`;
}

function buildGraphsHtml(basePath: string): string {
  const prefix = basePath === "/" ? "" : basePath;
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8" /><title>Console -> Graphs</title></head>
<body>
  <div id="main">
    <div class="graphWrapper" id="wrapper_101">
      <a class="hyperLink" href="${prefix}/graph.php?action=view&amp;local_graph_id=101&amp;rra_id=0">
        <img class="graphimage" id="graph_101" src="${prefix}/graph_image.php?local_graph_id=101&amp;rra_id=0" alt="PT E2E Nusantara - Metro-E 100Mbps" />
      </a>
    </div>
    <div class="graphWrapper" id="wrapper_102">
      <a class="hyperLink" href="${prefix}/graph.php?action=view&amp;local_graph_id=102&amp;rra_id=0">
        <img class="graphimage" id="graph_102" src="${prefix}/graph_image.php?local_graph_id=102&amp;rra_id=0" alt="PT E2E Nusantara - Backup IX 50Mbps" />
      </a>
    </div>
  </div>
</body>
</html>`;
}

function startMockCactiServer(baseUrlString: string): Promise<{
  close: () => Promise<void>;
}> {
  const target = new URL(baseUrlString);
  const basePath = target.pathname.replace(/\/+$/, "");
  const port = Number(target.port || (target.protocol === "https:" ? 443 : 80));

  const server = http.createServer(
    async (req: IncomingMessage, res: ServerResponse) => {
      const reqUrl = new URL(req.url ?? "/", target.origin);
      const pathname = reqUrl.pathname;
      const stripPrefix = basePath && pathname.startsWith(basePath)
        ? pathname.slice(basePath.length) || "/"
        : pathname;

      const hasValidSession = (req.headers.cookie ?? "").includes(
        CACTI_MOCK_COOKIE
      );

      if (stripPrefix === "/index.php" || stripPrefix === "/") {
        if (req.method === "POST") {
          const rawBody = await readRequestBody(req);
          const form = new URLSearchParams(rawBody);
          const username = form.get("login_username") ?? "";
          const password = form.get("login_password") ?? "";
          const isValidCustomer =
            username === E2E_CUSTOMER_USERNAME &&
            password === E2E_CUSTOMER_PASSWORD;
          const isValidService =
            username === E2E_SERVICE_USERNAME &&
            password === E2E_SERVICE_PASSWORD;

          if (isValidCustomer || isValidService) {
            res.writeHead(302, {
              "Set-Cookie": `${CACTI_MOCK_COOKIE}; Path=/; HttpOnly`,
              Location: `${basePath}/graph_view.php`,
            });
            res.end();
            return;
          }

          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildLoginHtml());
          return;
        }

        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Set-Cookie": `${CACTI_MOCK_COOKIE.split("=")[0]}=prelogin; Path=/; HttpOnly`,
        });
        res.end(buildLoginHtml());
        return;
      }

      if (!hasValidSession) {
        res.writeHead(302, { Location: `${basePath}/index.php` });
        res.end();
        return;
      }

      if (stripPrefix === "/graph_view.php") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buildGraphsHtml(basePath));
        return;
      }

      if (stripPrefix === "/graph_image.php") {
        res.writeHead(200, {
          "Content-Type": "image/png",
          "Content-Length": String(ONE_BY_ONE_PNG.length),
        });
        res.end(ONE_BY_ONE_PNG);
        return;
      }

      if (stripPrefix === "/graph_xport.php") {
        const graphId = Number(reqUrl.searchParams.get("local_graph_id") ?? 101);
        const csv = buildXportCsv(graphId, Date.now());
        res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8" });
        res.end(csv);
        return;
      }

      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
    }
  );

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, target.hostname, () => {
      resolve({
        close: () =>
          new Promise<void>((resClose, rejClose) => {
            server.close((err) => (err ? rejClose(err) : resClose()));
          }),
      });
    });
  });
}

async function assertNoEmDashes(page: Page): Promise<void> {
  const bodyText = await page.evaluate(() => document.body.innerText);
  expect(bodyText.includes(EM_DASH)).toBe(false);
}

async function assertMobileViewportClean(page: Page): Promise<void> {
  const layout = await page.evaluate(() => {
    const doc = document.documentElement;
    const interactive = Array.from(
      document.querySelectorAll<HTMLElement>("button, a")
    ).filter((el) => {
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        rect.width > 0 &&
        rect.height > 0
      );
    });

    const undersized = interactive
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || el.getAttribute("aria-label") || "").trim(),
        height: Math.round(el.getBoundingClientRect().height),
      }))
      .filter((item) => item.height < 44);

    return {
      scrollWidth: doc.scrollWidth,
      innerWidth: window.innerWidth,
      undersized,
    };
  });

  expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth);
  expect(layout.undersized).toEqual([]);
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

function formatWibDatetimeLocal(utcMs: number): string {
  const wib = new Date(utcMs + WIB_OFFSET_MS);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-${pad(
    wib.getUTCDate()
  )}T${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`;
}

function getPastWibMaintenanceWindow(now: Date = new Date()): {
  startLocal: string;
  endLocal: string;
  expectedMinutes: number | null;
} {
  const nowMinuteUtcMs = Math.floor(now.getTime() / 60_000) * 60_000;
  const nowWib = new Date(nowMinuteUtcMs + WIB_OFFSET_MS);
  const wibMonthStartUtcMs =
    Date.UTC(nowWib.getUTCFullYear(), nowWib.getUTCMonth(), 1, 0, 0, 0) -
    WIB_OFFSET_MS;
  const elapsedMs = nowMinuteUtcMs - wibMonthStartUtcMs;

  if (elapsedMs >= 60 * 60_000) {
    return {
      startLocal: formatWibDatetimeLocal(nowMinuteUtcMs - 60 * 60_000),
      endLocal: formatWibDatetimeLocal(nowMinuteUtcMs - 30 * 60_000),
      expectedMinutes: 30,
    };
  }

  if (elapsedMs >= 30 * 60_000) {
    return {
      startLocal: formatWibDatetimeLocal(wibMonthStartUtcMs),
      endLocal: formatWibDatetimeLocal(wibMonthStartUtcMs + 30 * 60_000),
      expectedMinutes: 30,
    };
  }

  if (elapsedMs >= 2 * 60_000) {
    const endUtcMs = nowMinuteUtcMs - 60_000;
    return {
      startLocal: formatWibDatetimeLocal(wibMonthStartUtcMs),
      endLocal: formatWibDatetimeLocal(endUtcMs),
      expectedMinutes: Math.round((endUtcMs - wibMonthStartUtcMs) / 60_000),
    };
  }

  return {
    startLocal: formatWibDatetimeLocal(wibMonthStartUtcMs),
    endLocal: formatWibDatetimeLocal(wibMonthStartUtcMs + 60_000),
    expectedMinutes: null,
  };
}

function getCurrentWibMonth(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "12";
  return `${year}-${month}`;
}

test.describe("Passnet Corporate MRTG & SLA Portal E2E + Antislop", () => {
  let mockCacti: { close: () => Promise<void> } | null = null;
  let db: PrismaClient | null = null;
  let dbReady = false;

  test.beforeAll(async () => {
    const cactiUrl =
      process.env.CACTI_BASE_URL ?? "http://127.0.0.1:18080/cacti";
    const parsedCacti = new URL(cactiUrl);
    if (
      parsedCacti.hostname === "127.0.0.1" ||
      parsedCacti.hostname === "localhost"
    ) {
      mockCacti = await startMockCactiServer(cactiUrl);
    }

    if (!process.env.DATABASE_URL) {
      return;
    }

    const client = new PrismaClient();
    try {
      await client.$queryRaw`SELECT 1`;
      const adminHash = await hashPassword(E2E_ADMIN_PASSWORD);
      await client.adminUser.upsert({
        where: { email: E2E_ADMIN_EMAIL.toLowerCase() },
        update: {
          name: "E2E NOC Admin",
          passwordHash: adminHash,
          isActive: true,
        },
        create: {
          email: E2E_ADMIN_EMAIL.toLowerCase(),
          name: "E2E NOC Admin",
          passwordHash: adminHash,
          isActive: true,
        },
      });
      db = client;
      dbReady = true;
    } catch {
      await client.$disconnect().catch(() => undefined);
      dbReady = false;
    }
  });

  test.afterAll(async () => {
    if (db) {
      await db.$disconnect().catch(() => undefined);
    }
    if (mockCacti) {
      await mockCacti.close();
    }
  });

  test("covers customer MRTG, Link Down alert, SLA CSV, mobile 390px layout, Admin NOC workflow, and zero em dashes", async ({
    browser,
  }) => {
    test.skip(
      !dbReady || !db,
      "PostgreSQL test database is not configured or migrated for E2E execution."
    );

    const customerContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const customerPage = await customerContext.newPage();

    // Flow 1: Customer login -> /monitoring -> range switches + Link Down (> 5 menit) banner
    await customerPage.goto("/login");
    await assertNoEmDashes(customerPage);

    await customerPage.getByLabel("Username Cacti").fill(E2E_CUSTOMER_USERNAME);
    await customerPage.getByLabel("Kata Sandi").fill(E2E_CUSTOMER_PASSWORD);
    await customerPage.getByRole("button", { name: "Masuk ke Portal" }).click();

    await customerPage.waitForURL("**/monitoring");
    await expect(
      customerPage.getByRole("heading", { name: "Monitoring Traffic MRTG" })
    ).toBeVisible();

    const mainGraphImg = customerPage.locator("main img").first();
    await expect(mainGraphImg).toBeVisible();
    await expect
      .poll(async () =>
        mainGraphImg.evaluate((el: HTMLImageElement) => el.naturalWidth)
      )
      .toBeGreaterThan(0);

    for (const label of ["Per Minggu (7 Hari)", "30 Hari", "Per Hari (24 Jam)"]) {
      await customerPage.getByRole("button", { name: label }).click();
      await expect
        .poll(async () =>
          mainGraphImg.evaluate((el: HTMLImageElement) => el.naturalWidth)
        )
        .toBeGreaterThan(0);
    }

    // Trigger Admin monitoring pass via Admin context so circuit #101 gets a Link Down (> 5 min) alert
    const adminContext = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    const adminPage = await adminContext.newPage();

    await adminPage.goto("/admin/login");
    await assertNoEmDashes(adminPage);
    await adminPage.getByLabel("Email Admin NOC").fill(E2E_ADMIN_EMAIL);
    await adminPage.getByLabel("Kata Sandi").fill(E2E_ADMIN_PASSWORD);
    await adminPage.getByRole("button", { name: "Masuk Admin NOC" }).click();
    await adminPage.waitForURL("**/admin");

    await adminPage.getByRole("button", { name: "Cek Sekarang" }).click();
    const alertsPanel = adminPage.getByRole("region", {
      name: "Panel Alert Link Down Aktif dan Status Cacti",
    });
    await expect(alertsPanel.getByText("1 Link Down Aktif")).toBeVisible();
    await expect(alertsPanel.getByText("Graph #101")).toBeVisible();

    // Customer refreshes /monitoring and sees Link Down (> 5 Menit) banner
    await customerPage.reload();
    await expect(
      customerPage.getByRole("alert").getByText("Link Down (> 5 Menit)")
    ).toBeVisible();
    await assertNoEmDashes(customerPage);

    // Flow 2: /sla monthly recalculation table + CSV download HTTP 200
    await customerPage.goto("/sla");
    await expect(
      customerPage.getByRole("heading", { name: "Laporan SLA Bulanan" })
    ).toBeVisible();
    await expect(customerPage.locator("table").first()).toBeVisible();
    await assertNoEmDashes(customerPage);

    const month = getCurrentWibMonth();
    const csvResponse = await customerPage.request.get(
      `/api/sla/export?month=${encodeURIComponent(month)}&format=csv`
    );
    expect(csvResponse.status()).toBe(200);
    expect(csvResponse.headers()["content-type"]).toContain("text/csv");

    // Flow 3: Mobile 390x844 check across /monitoring, /sla, /tickets
    await customerPage.setViewportSize({ width: 390, height: 844 });

    await customerPage.goto("/monitoring");
    await expect(customerPage.locator("main img").first()).toBeVisible();
    await assertMobileViewportClean(customerPage);
    await assertNoEmDashes(customerPage);

    await customerPage.goto("/sla");
    await expect(
      customerPage.getByRole("heading", { name: "Ringkasan SLA per Circuit" })
    ).toBeVisible();
    await expect(customerPage.locator("article").first()).toBeVisible();
    await assertMobileViewportClean(customerPage);
    await assertNoEmDashes(customerPage);

    await customerPage.goto("/tickets");
    await expect(
      customerPage.getByRole("heading", { name: "Buat Tiket Kendala Baru" })
    ).toBeVisible();
    await assertMobileViewportClean(customerPage);
    await assertNoEmDashes(customerPage);

    // Submit a customer trouble ticket for Admin NOC reply check in Flow 4
    const ticketSubject = `E2E Link Down ${Date.now()}`;
    await customerPage.locator("#ticket-subject").fill(ticketSubject);
    await customerPage.locator("#ticket-pic").fill("Budi 081234567890");
    await customerPage
      .locator("#ticket-description")
      .fill("Gangguan link E2E terdeteksi lebih dari 5 menit pada circuit 101.");
    await customerPage
      .getByRole("button", { name: "Kirim Tiket ke NOC Passnet" })
      .click();
    await expect(customerPage.getByText(ticketSubject)).toBeVisible();

    // Flow 4: Admin NOC excludes alert, adds maintenance event, verifies /sla updates, and replies to ticket
    await adminPage.getByRole("tab", { name: "Laporan SLA" }).click();
    await expect(
      adminPage.getByRole("heading", {
        name: "Laporan SLA Bulanan Semua Customer",
      })
    ).toBeVisible();

    const excludeBtn = adminPage.getByRole("button", { name: "Kecualikan" }).first();
    await expect(excludeBtn).toBeVisible();
    await excludeBtn.click();
    await adminPage
      .getByRole("button", { name: "Konfirmasi Kecualikan" })
      .click();
    await expect(
      adminPage.getByRole("button", { name: "Hitung Kembali" }).first()
    ).toBeVisible();

    const { startLocal, endLocal, expectedMinutes } =
      getPastWibMaintenanceWindow();

    const circuitSelect = adminPage.locator("#manual-sla-circuit");
    const firstCircuitOption = circuitSelect.locator("option").nth(1);
    await expect(firstCircuitOption).toBeAttached();
    const firstCircuitValue = await firstCircuitOption.getAttribute("value");
    expect(firstCircuitValue).toBeTruthy();
    await circuitSelect.selectOption(firstCircuitValue ?? "");
    await adminPage
      .locator("#manual-sla-event-type")
      .selectOption("MAINTENANCE");
    await adminPage.locator("#manual-sla-started-at").fill(startLocal);
    await adminPage.locator("#manual-sla-ended-at").fill(endLocal);
    await adminPage
      .locator("#manual-sla-reason")
      .fill("E2E scheduled maintenance window");
    await adminPage.getByRole("button", { name: "Simpan Event SLA" }).click();
    if (expectedMinutes === 30) {
      await expect(
        adminPage.getByText(/30(\.0+)?\s*menit/i).first()
      ).toBeVisible();
    } else if (expectedMinutes !== null) {
      await expect(
        adminPage
          .getByText(new RegExp(`${expectedMinutes}(\\.0+)?\\s*menit`, "i"))
          .first()
      ).toBeVisible();
    } else {
      await expect(
        adminPage.getByText(/E2E scheduled maintenance window/i).first()
      ).toBeVisible();
    }

    await customerPage.goto("/sla");
    await expect(
      customerPage.getByText(/E2E scheduled maintenance window/i)
    ).toBeVisible();
    await assertNoEmDashes(customerPage);

    await adminPage.getByRole("tab", { name: "Antrean Tiket" }).click();
    const ticketCard = adminPage.locator("article", { hasText: ticketSubject });
    await expect(ticketCard).toBeVisible();
    await ticketCard.getByRole("button", { name: "Tanggapi Tiket" }).click();
    await ticketCard
      .getByLabel("Balasan NOC")
      .fill("NOC Passnet sedang memeriksa optical power dan BGP session.");
    await ticketCard.getByRole("button", { name: "Kirim Balasan" }).click();
    await expect(
      ticketCard.getByText(
        "NOC Passnet sedang memeriksa optical power dan BGP session."
      )
    ).toBeVisible();
    await assertNoEmDashes(adminPage);

    await customerContext.close();
    await adminContext.close();
  });
});
