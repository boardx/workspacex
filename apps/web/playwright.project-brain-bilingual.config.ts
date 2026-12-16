import { defineConfig, devices } from "@playwright/test";

/**
 * Dedicated Playwright configuration for R20 Bilingual Full Parity E2E
 * and R40 Project Brain v1.0 AT-01..AT-20 Real Browser Acceptance.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["bilingual-full-parity.spec.ts", "project-brain-at01-at20.spec.ts"],
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 1,
  timeout: 240_000,
  expect: {
    timeout: 60_000,
  },
  reporter: process.env.CI ? "line" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3297",
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
  },
  projects: [
    {
      name: "bilingual-full-parity",
      testMatch: ["bilingual-full-parity.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      },
    },
    {
      name: "project-brain-at01-at20",
      testMatch: ["project-brain-at01-at20.spec.ts"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        deviceScaleFactor: 2,
      },
    },
  ],
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "NEXT_DIST_DIR=.next-pb-e2e pnpm exec next dev -p 3297 -H 127.0.0.1",
        url: "http://127.0.0.1:3297",
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
