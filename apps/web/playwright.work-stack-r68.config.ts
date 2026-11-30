import { defineConfig } from "@playwright/test";
import base from "./playwright.chat-read.config";

const servers = Array.isArray(base.webServer) ? base.webServer : [];
export default defineConfig({
  ...base,
  projects: [{ ...base.projects![0], testMatch: /work-stack-board-browser\.spec\.ts$/ }],
  outputDir: "test-results/work-stack-r68",
  reporter: [["list"], ["json", { outputFile: "test-results/work-stack-r68-summary.json" }]],
  use: { ...base.use, trace: "on" },
  webServer: servers.map(server => server.command.includes("loopback-deep-agent-provider.ts")
    ? { ...server, env: { ...server.env, LOOPBACK_BOARD_BROWSER: "1" } }
    : server),
});
