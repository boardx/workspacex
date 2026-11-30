import { defineConfig } from "@playwright/test";
import base from "./playwright.chat-read.config";

const servers = Array.isArray(base.webServer) ? base.webServer : [];
export default defineConfig({
  ...base,
  projects: [{ ...base.projects![0], testMatch: /work-stack-s158-browser\.spec\.ts$/ }],
  outputDir: "test-results/work-stack-r56",
  reporter: [["list"], ["json", { outputFile: "test-results/work-stack-r56-summary.json" }]],
  use: { ...base.use, trace: "on" },
  webServer: servers.map(server => {
    if (server.command.includes("loopback-skill-sandbox.ts")) {
      return {
        ...server,
        command: "pnpm --filter @repo/api exec tsx scripts/work-stack-browser-sandbox.ts",
        env: { ...server.env, WORK_STACK_BROWSER_SANDBOX_PORT: server.env?.LOOPBACK_SKILL_SANDBOX_PORT ?? "" },
      };
    }
    if (server.command.includes("loopback-deep-agent-provider.ts")) {
      return { ...server, env: { ...server.env, LOOPBACK_S158_BROWSER: "1" } };
    }
    return server;
  }),
});
