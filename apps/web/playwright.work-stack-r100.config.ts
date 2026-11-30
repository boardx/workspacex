import { defineConfig } from "@playwright/test";
import base from "./playwright.chat-read.config";

const servers = Array.isArray(base.webServer) ? base.webServer : [];
const seed = "pnpm --filter @repo/api exec tsx scripts/seed-chat-read-e2e.ts";
export default defineConfig({
  ...base,
  projects: [{ ...base.projects![0], testMatch: /work-stack-document-review-draft-browser\.spec\.ts$/ }],
  outputDir: "test-results/work-stack-r100",
  reporter: [["list"], ["json", { outputFile: "test-results/work-stack-r100-summary.json" }]],
  use: { ...base.use, trace: "on" },
  webServer: servers.map(server => {
    if (server.command.includes("loopback-deep-agent-provider.ts")) {
      return { ...server, env: { ...server.env, LOOPBACK_S014_REVIEW_BROWSER: "1" } };
    }
    if (server.command.includes(seed)) {
      return {
        ...server, env: { ...server.env, CHAT_E2E_DOCUMENT_REVIEW_RECEIPT: "1" },
        command: server.command.replace(seed, `${seed} && pnpm --filter @repo/api exec tsx scripts/seed-chat-document-review-receipt-e2e.ts`),
      };
    }
    return server;
  }),
});
