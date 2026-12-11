import { defineConfig, devices } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000";
const skipWebServer = process.env.E2E_SKIP_WEBSERVER === "1";

const cactiBaseUrl =
  process.env.CACTI_BASE_URL ?? "http://127.0.0.1:18080/cacti";
const sessionEncryptionKey =
  process.env.SESSION_ENCRYPTION_KEY ??
  "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL,
    headless: true,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  ...(skipWebServer
    ? {}
    : {
        webServer: {
          command: "npm run start",
          url: `${baseURL}/login`,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: {
            ...process.env,
            CACTI_BASE_URL: cactiBaseUrl,
            SESSION_ENCRYPTION_KEY: sessionEncryptionKey,
            CACTI_SERVICE_USERNAME:
              process.env.CACTI_SERVICE_USERNAME ?? "svc_e2e_ro",
            CACTI_SERVICE_PASSWORD:
              process.env.CACTI_SERVICE_PASSWORD ?? "svc-e2e-password",
          },
        },
      }),
});
