import { defineConfig } from "@playwright/test";
import base from "./playwright.chat-read.config";
import { W055_BROWSER_VERSIONS } from "./e2e/work-stack-process-fixture";

const servers = Array.isArray(base.webServer) ? base.webServer : [];
export default defineConfig({
  ...base,
  projects: [{ ...base.projects![0], testMatch: /work-stack-process-browser\.spec\.ts$/ }],
  outputDir: "test-results/work-stack-r73",
  reporter: [["list"], ["json", { outputFile: "test-results/work-stack-r73-summary.json" }]],
  use: { ...base.use, trace: "on" },
  webServer: servers.map(server => {
    if (server.command.includes("loopback-deep-agent-provider.ts")) {
      return { ...server, env: { ...server.env, LOOPBACK_W055_BROWSER: "1" } };
    }
    if (server.command.includes("seed-chat-read-e2e.ts")) {
      return { ...server, env: {
        ...server.env, CHAT_E2E_W055: "1",
        CHAT_E2E_W055_POLICY_VERSION: W055_BROWSER_VERSIONS.policy,
        CHAT_E2E_W055_EVENT_VERSION: W055_BROWSER_VERSIONS.event,
      } };
    }
    return server;
  }),
});
