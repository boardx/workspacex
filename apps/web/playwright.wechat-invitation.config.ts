import { defineConfig } from "@playwright/test";

const port = 39695;
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: "wechat-invitation.browser.ts",
  workers: 1,
  timeout: 180_000,
  expect: { timeout: 60_000 },
  use: { baseURL, screenshot: "only-on-failure" },
  webServer: {
    command: `NEXT_DIST_DIR=.next-e2e WECHAT_APP_ID=wx-local-fixture NEXT_PUBLIC_API_URL=/api next dev -H 127.0.0.1 -p ${port}`,
    // Compile the workspace before starting the navigation assertions.
    url: baseURL + "/projects",
    reuseExistingServer: !process.env.CI,
    timeout: 300_000,
  },
});
