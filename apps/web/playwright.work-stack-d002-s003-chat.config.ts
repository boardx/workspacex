import { defineConfig } from "@playwright/test";
import base from "./playwright.chat-read.config";

export default defineConfig({
  ...base,
  // The normal isolated fixture must already be staged. The shared chat-read
  // bootstrap recreates its seed org, which would erase the binding under test.
  webServer: undefined,
  projects: [{ ...base.projects![0], testMatch: /work-stack-d002-s003-chat-browser\.spec\.ts$/ }],
  outputDir: "test-results/work-stack-d002-s003-chat",
  reporter: [["list"], ["json", { outputFile: "test-results/work-stack-d002-s003-chat-summary.json" }]],
  use: { ...base.use, trace: "on" },
});
