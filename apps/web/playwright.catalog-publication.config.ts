import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: "catalog-publication.live.ts",
  timeout: 300000,
  workers: 1,
  retries: 0,
  use: {
    baseURL: process.env.WSX_CATALOG_BASE_URL ?? "https://devapp.boardx.us",
    ...devices["Desktop Chrome"],
    locale: "zh-CN",
  },
});
