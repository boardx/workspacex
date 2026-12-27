import { defineConfig, devices } from "@playwright/test";

/**
 * Dedicated Playwright configuration for Round E18:
 * Real Browser Zero-Login 10-Module Core Capability E2E Suite.
 */
export default defineConfig({
  testDir: "./e2e",
  testMatch: ["guest-core-10-modules.spec.ts"],
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 1,
  timeout: 180_000,
  expect: {
    timeout: 45_000,
  },
  reporter: process.env.CI ? "line" : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3198",
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    acceptDownloads: true,
  },
  projects: [
    {
      name: "guest-core-10-modules",
      testMatch: ["guest-core-10-modules.spec.ts"],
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
        command:
          "WORKSPACEX_EDITION=local WORKSPACEX_ISOLATED_MODE=1 NODE_OPTIONS=--max-old-space-size=6144 NEXT_DIST_DIR=.next-guest-core-10-e2e pnpm exec next dev -p 3198 -H 127.0.0.1",
        url: "http://127.0.0.1:3198/login",
        reuseExistingServer: !process.env.CI,
        timeout: 180_000,
      },
});
